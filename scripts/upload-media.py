#!/usr/bin/env python3
"""Upload media files from a Sill content export to an S3-compatible bucket.

Only files listed under media/ in content/manifest.json are candidates. An
object is skipped when its SHA-256 metadata and size already match the manifest;
objects are never deleted. Configuration comes from MEDIA_S3_ENDPOINT,
MEDIA_S3_BUCKET, MEDIA_S3_ACCESS_KEY_ID, MEDIA_S3_SECRET_ACCESS_KEY and, when
needed, MEDIA_S3_REGION and MEDIA_S3_PATH_STYLE.
"""
import datetime as dt
import hashlib
import hmac
import json
import mimetypes
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()
CACHE_CONTROL = "public, max-age=0, must-revalidate"


class UploadError(Exception):
    pass


def required_env(name):
    value = os.environ.get(name, "")
    if not value:
        raise UploadError(f"set {name}")
    return value


def endpoint():
    raw = required_env("MEDIA_S3_ENDPOINT").rstrip("/")
    try:
        parsed = urllib.parse.urlsplit(raw)
    except ValueError:
        raise UploadError("MEDIA_S3_ENDPOINT is not a URL")
    if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.username or parsed.password or parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        raise UploadError("MEDIA_S3_ENDPOINT must be an absolute http(s) URL without credentials, a path, query or fragment")
    return parsed


def valid_key(key):
    if not key or "\\" in key or "\0" in key:
        return False
    return all(part not in ("", ".", "..") and all(ord(ch) >= 32 and ord(ch) != 127 for ch in part) for part in key.split("/"))


def media_types(content):
    types = {}
    try:
        lines = (content / "media.jsonl").read_text().splitlines()
    except OSError as err:
        raise UploadError(f"could not read media.jsonl: {err}")
    for line in lines:
        if not line.strip():
            continue
        try:
            item = json.loads(line)
        except json.JSONDecodeError as err:
            raise UploadError(f"media.jsonl is not JSON Lines: {err}")
        url = item.get("url", "")
        mime = item.get("mime", "")
        if url.startswith("/media/") and mime:
            types[url[len("/media/"):]] = mime
    return types


def manifest_media(content):
    try:
        manifest = json.loads((content / "manifest.json").read_text())
    except (OSError, json.JSONDecodeError) as err:
        raise UploadError(f"could not read manifest.json: {err}")
    entries = []
    for item in manifest.get("files", []):
        path_name = item.get("path", "")
        if not path_name.startswith("media/"):
            continue
        key = path_name[len("media/"):]
        sha256 = item.get("sha256", "")
        size = item.get("size")
        if not valid_key(key):
            raise UploadError(f"manifest has an unusable media path: {path_name}")
        if not re.fullmatch(r"[0-9a-f]{64}", sha256):
            raise UploadError(f"manifest has no lowercase SHA-256 for {path_name}")
        if not isinstance(size, int) or size < 0:
            raise UploadError(f"manifest has no valid size for {path_name}")
        path = content / path_name
        if not path.is_file() or path.is_symlink():
            raise UploadError(f"manifest lists {path_name}, but it is not a regular file")
        resolved = path.resolve()
        try:
            resolved.relative_to(content.resolve())
        except ValueError:
            raise UploadError(f"manifest lists {path_name}, but it is outside the content directory")
        entry = {"key": key, "path": resolved, "size": size, "sha256": sha256}
        verified_bytes(entry)
        entries.append(entry)
    return entries


def verified_bytes(item):
    body = item["path"].read_bytes()
    if len(body) != item["size"] or hashlib.sha256(body).hexdigest() != item["sha256"]:
        raise UploadError(f"media/{item['key']} differs from its size or SHA-256 in the manifest")
    return body


def aws_quote(text, safe="/"):
    return urllib.parse.quote(text, safe=safe)


def canonical_request(method, uri, payload_hash, headers):
    canonical_headers = ""
    for name in sorted(headers):
        value = " ".join(str(headers[name]).strip().split())
        canonical_headers += f"{name}:{value}\n"
    signed_names = ";".join(sorted(headers))
    canonical = "\n".join([method, uri, "", canonical_headers, signed_names, payload_hash])
    return canonical, signed_names


def sign_v4(method, host, uri, payload_hash, region, access_key, secret_key, extra_headers, now=None):
    now = now or dt.datetime.now(dt.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    short_date = now.strftime("%Y%m%d")
    headers = {
        "host": host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
        **{name.lower(): value for name, value in extra_headers.items()},
    }
    canonical, signed_names = canonical_request(method, uri, payload_hash, headers)
    scope = f"{short_date}/{region}/s3/aws4_request"
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256",
        amz_date,
        scope,
        hashlib.sha256(canonical.encode()).hexdigest(),
    ])

    def digest(key, value):
        return hmac.new(key, value.encode(), hashlib.sha256).digest()

    key = digest(("AWS4" + secret_key).encode(), short_date)
    key = digest(key, region)
    key = digest(key, "s3")
    key = digest(key, "aws4_request")
    signature = hmac.new(key, string_to_sign.encode(), hashlib.sha256).hexdigest()
    authorization = f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={signed_names}, Signature={signature}"
    return {"Authorization": authorization, "X-Amz-Date": amz_date, "X-Amz-Content-Sha256": payload_hash}


class S3Client:
    def __init__(self):
        self.parsed_endpoint = endpoint()
        self.bucket = required_env("MEDIA_S3_BUCKET")
        self.access_key = required_env("MEDIA_S3_ACCESS_KEY_ID")
        self.secret_key = required_env("MEDIA_S3_SECRET_ACCESS_KEY")
        self.region = os.environ.get("MEDIA_S3_REGION", "auto") or "auto"
        self.path_style = os.environ.get("MEDIA_S3_PATH_STYLE", "").lower() in ("1", "true", "yes")

    def target(self, key):
        encoded_key = aws_quote(key)
        host = self.parsed_endpoint.netloc
        if self.path_style:
            path = "/" + aws_quote(self.bucket) + "/" + encoded_key
        else:
            host = self.bucket + "." + host
            path = "/" + encoded_key
        url = urllib.parse.urlunsplit((self.parsed_endpoint.scheme, host, path, "", ""))
        return host, path, url

    def request(self, method, key, body=b"", extra_headers=None):
        host, path, url = self.target(key)
        payload_hash = hashlib.sha256(body).hexdigest() if body else EMPTY_SHA256
        signed = sign_v4(method, host, path, payload_hash, self.region, self.access_key, self.secret_key, extra_headers or {})
        headers = {**signed, **(extra_headers or {})}
        request = urllib.request.Request(url, data=body if method == "PUT" else None, method=method, headers=headers)
        try:
            return urllib.request.urlopen(request, timeout=60)
        except urllib.error.HTTPError as err:
            if method == "HEAD" and err.code == 404:
                return err
            detail = err.read().decode(errors="replace")[:500]
            raise UploadError(f"{method} {key}: S3 answered {err.code}" + (f": {detail}" if detail else ""))
        except urllib.error.URLError as err:
            raise UploadError(f"{method} {key}: {err.reason}")

    def unchanged(self, item):
        response = self.request("HEAD", item["key"])
        if response.status == 404:
            return False
        if response.status != 200:
            raise UploadError(f"HEAD {item['key']}: S3 answered {response.status}")
        remote_hash = response.headers.get("x-amz-meta-sha256", "")
        remote_size = response.headers.get("content-length", "")
        response.close()
        return remote_hash == item["sha256"] and remote_size == str(item["size"])

    def upload(self, item, body, mime):
        headers = {
            "Content-Type": mime,
            "Cache-Control": CACHE_CONTROL,
            "X-Amz-Meta-Sha256": item["sha256"],
        }
        if mime == "application/pdf":
            headers["Content-Disposition"] = "attachment"
        response = self.request("PUT", item["key"], body, headers)
        if response.status not in (200, 204):
            raise UploadError(f"PUT {item['key']}: S3 answered {response.status}")
        response.close()


def upload(content):
    items = manifest_media(content)
    if not items:
        print("the export has no media files to upload")
        return 0, 0
    types = media_types(content)
    client = S3Client()
    uploaded = 0
    unchanged = 0
    for item in items:
        if client.unchanged(item):
            unchanged += 1
            continue
        mime = types.get(item["key"]) or mimetypes.guess_type(item["key"])[0] or "application/octet-stream"
        client.upload(item, verified_bytes(item), mime)
        uploaded += 1
        print(f"uploaded {item['key']}")
    print(f"uploaded {uploaded}, unchanged {unchanged}")
    return uploaded, unchanged


def main():
    content = Path(sys.argv[1] if len(sys.argv) > 1 else "content").resolve()
    if len(sys.argv) > 2:
        raise UploadError("usage: scripts/upload-media.py [content directory]")
    if not content.is_dir():
        raise UploadError(f"content directory does not exist: {content}")
    upload(content)


if __name__ == "__main__":
    try:
        main()
    except UploadError as err:
        print(f"upload-media: {err}", file=sys.stderr)
        sys.exit(1)
