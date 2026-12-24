#!/usr/bin/env python3
import contextlib
import datetime as dt
import hashlib
import hmac
import http.server
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
import unittest.mock
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "scripts" / "upload-media.py"
SPEC = importlib.util.spec_from_file_location("upload_media", SCRIPT)
UPLOAD_MEDIA = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(UPLOAD_MEDIA)


class FakeS3(http.server.BaseHTTPRequestHandler):
    objects = {}
    puts = []

    def log_message(self, *args):
        pass

    def key(self):
        prefix = "/test-bucket/"
        if not self.path.startswith(prefix):
            return ""
        return self.path[len(prefix):]

    def check_auth(self, body=b""):
        authorization = self.headers.get("authorization", "")
        prefix = "AWS4-HMAC-SHA256 "
        if not authorization.startswith(prefix):
            self.send_error(403, "missing SigV4 authorization")
            return False
        try:
            parts = dict(part.split("=", 1) for part in authorization[len(prefix):].split(", "))
            credential = parts["Credential"]
            signed_names = parts["SignedHeaders"]
            given_signature = parts["Signature"]
        except (KeyError, ValueError):
            self.send_error(403, "malformed SigV4 authorization")
            return False
        payload_hash = self.headers.get("x-amz-content-sha256", "")
        if payload_hash != hashlib.sha256(body).hexdigest():
            self.send_error(403, "wrong payload hash")
            return False
        amz_date = self.headers.get("x-amz-date", "")
        scope = f"{amz_date[:8]}/auto/s3/aws4_request"
        if credential != "test-access/" + scope or not amz_date.endswith("Z"):
            self.send_error(403, "wrong SigV4 credential scope")
            return False
        canonical_headers = ""
        for name in signed_names.split(";"):
            value = self.headers.get(name)
            if value is None:
                self.send_error(403, "a signed header is missing")
                return False
            canonical_headers += f"{name}:{' '.join(value.strip().split())}\n"
        canonical = "\n".join([self.command, self.path, "", canonical_headers, signed_names, payload_hash])
        string_to_sign = "\n".join([
            "AWS4-HMAC-SHA256",
            amz_date,
            scope,
            hashlib.sha256(canonical.encode()).hexdigest(),
        ])

        def digest(key, value):
            return hmac.new(key, value.encode(), hashlib.sha256).digest()

        key = digest(b"AWS4test-secret", amz_date[:8])
        key = digest(key, "auto")
        key = digest(key, "s3")
        key = digest(key, "aws4_request")
        expected = hmac.new(key, string_to_sign.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, given_signature):
            self.send_error(403, "wrong SigV4 signature")
            return False
        return True

    def do_HEAD(self):
        if not self.check_auth():
            return
        item = self.objects.get(self.key())
        if item is None:
            self.send_response(404)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("content-length", str(len(item["body"])))
        self.send_header("x-amz-meta-sha256", item["sha256"])
        self.end_headers()

    def do_PUT(self):
        length = int(self.headers.get("content-length", "0"))
        body = self.rfile.read(length)
        if not self.check_auth(body):
            return
        key = self.key()
        record = {
            "body": body,
            "sha256": self.headers.get("x-amz-meta-sha256", ""),
            "content_type": self.headers.get("content-type", ""),
            "cache_control": self.headers.get("cache-control", ""),
            "content_disposition": self.headers.get("content-disposition", ""),
        }
        self.objects[key] = record
        self.puts.append((key, record))
        self.send_response(200)
        self.end_headers()


def write_export(root, files):
    media = root / "media"
    media.mkdir(parents=True, exist_ok=True)
    manifest_files = []
    media_lines = []
    entries = root / "entries.jsonl"
    entries.write_bytes(b"")
    for key, (body, mime) in files.items():
        path = media / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        sha256 = hashlib.sha256(body).hexdigest()
        manifest_files.append({"path": "media/" + key, "size": len(body), "sha256": sha256})
        media_lines.append(json.dumps({"id": key, "filename": key.rsplit("/", 1)[-1], "mime": mime, "url": "/media/" + key}))
    for name in ("entries.jsonl", "media.jsonl"):
        data = (root / name).read_bytes() if name != "media.jsonl" else ("\n".join(media_lines) + ("\n" if media_lines else "")).encode()
        if name == "media.jsonl":
            (root / name).write_bytes(data)
        manifest_files.insert(0 if name == "entries.jsonl" else 1, {"path": name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    (root / "manifest.json").write_text(json.dumps({"format": "json", "entries": 0, "files": manifest_files}))


class SigV4ReferenceTest(unittest.TestCase):
    def test_aws_put_object_reference_vector_with_encoded_key(self):
        payload_hash = "44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072"
        headers = {
            "host": "examplebucket.s3.amazonaws.com",
            "x-amz-content-sha256": payload_hash,
            "x-amz-date": "20130524T000000Z",
            "date": "Fri, 24 May 2013 00:00:00 GMT",
            "x-amz-storage-class": "REDUCED_REDUNDANCY",
        }
        uri = "/" + UPLOAD_MEDIA.aws_quote("test$file.text")
        self.assertEqual(uri, "/test%24file.text")
        canonical, signed_names = UPLOAD_MEDIA.canonical_request("PUT", uri, payload_hash, headers)
        self.assertEqual(canonical, "\n".join([
            "PUT",
            "/test%24file.text",
            "",
            "date:Fri, 24 May 2013 00:00:00 GMT",
            "host:examplebucket.s3.amazonaws.com",
            "x-amz-content-sha256:44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072",
            "x-amz-date:20130524T000000Z",
            "x-amz-storage-class:REDUCED_REDUNDANCY",
            "",
            "date;host;x-amz-content-sha256;x-amz-date;x-amz-storage-class",
            payload_hash,
        ]))
        self.assertEqual(signed_names, "date;host;x-amz-content-sha256;x-amz-date;x-amz-storage-class")
        signed = UPLOAD_MEDIA.sign_v4(
            "PUT",
            "examplebucket.s3.amazonaws.com",
            uri,
            payload_hash,
            "us-east-1",
            "AKIAIOSFODNN7EXAMPLE",
            "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
            {"Date": "Fri, 24 May 2013 00:00:00 GMT", "X-Amz-Storage-Class": "REDUCED_REDUNDANCY"},
            now=dt.datetime(2013, 5, 24, tzinfo=dt.timezone.utc),
        )
        self.assertIn("Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd", signed["Authorization"])


class UploadMediaTest(unittest.TestCase):
    def setUp(self):
        FakeS3.objects = {}
        FakeS3.puts = []
        self.server = http.server.HTTPServer(("127.0.0.1", 0), FakeS3)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.temp = tempfile.TemporaryDirectory()
        self.content = Path(self.temp.name) / "content"
        self.content.mkdir()
        write_export(self.content, {
            "2026/12/photo.png": (b"png one", "image/png"),
            "2026/12/guide.pdf": (b"pdf one", "application/pdf"),
        })

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.temp.cleanup()

    def run_upload(self):
        env = os.environ.copy()
        env.update({
            "MEDIA_S3_ENDPOINT": f"http://127.0.0.1:{self.server.server_address[1]}",
            "MEDIA_S3_BUCKET": "test-bucket",
            "MEDIA_S3_ACCESS_KEY_ID": "test-access",
            "MEDIA_S3_SECRET_ACCESS_KEY": "test-secret",
            "MEDIA_S3_REGION": "auto",
            "MEDIA_S3_PATH_STYLE": "true",
        })
        return subprocess.run(
            [sys.executable, str(SCRIPT), str(self.content)],
            env=env,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )

    def test_uploads_only_changed_files(self):
        first = self.run_upload()
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertIn("uploaded 2, unchanged 0", first.stdout)
        self.assertEqual(len(FakeS3.puts), 2)
        photo = FakeS3.objects["2026/12/photo.png"]
        self.assertEqual(photo["body"], b"png one")
        self.assertEqual(photo["sha256"], hashlib.sha256(b"png one").hexdigest())
        self.assertEqual(photo["content_type"], "image/png")
        self.assertEqual(photo["cache_control"], "public, max-age=0, must-revalidate")
        pdf = FakeS3.objects["2026/12/guide.pdf"]
        self.assertEqual(pdf["content_type"], "application/pdf")
        self.assertEqual(pdf["content_disposition"], "attachment")

        second = self.run_upload()
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertIn("uploaded 0, unchanged 2", second.stdout)
        self.assertEqual(len(FakeS3.puts), 2)

        write_export(self.content, {
            "2026/12/photo.png": (b"png changed", "image/png"),
            "2026/12/guide.pdf": (b"pdf one", "application/pdf"),
        })
        third = self.run_upload()
        self.assertEqual(third.returncode, 0, third.stderr)
        self.assertIn("uploaded 1, unchanged 1", third.stdout)
        self.assertEqual(len(FakeS3.puts), 3)
        self.assertEqual(FakeS3.puts[-1][0], "2026/12/photo.png")
        self.assertEqual(FakeS3.objects["2026/12/photo.png"]["body"], b"png changed")


    def test_refuses_a_file_changed_after_the_first_check(self):
        path = self.content / "media" / "2026/12/photo.png"

        def mutate_before_put(client, item):
            path.write_bytes(b"png two")
            return False

        env = {
            "MEDIA_S3_ENDPOINT": f"http://127.0.0.1:{self.server.server_address[1]}",
            "MEDIA_S3_BUCKET": "test-bucket",
            "MEDIA_S3_ACCESS_KEY_ID": "test-access",
            "MEDIA_S3_SECRET_ACCESS_KEY": "test-secret",
            "MEDIA_S3_REGION": "auto",
            "MEDIA_S3_PATH_STYLE": "true",
        }
        with unittest.mock.patch.dict(os.environ, env), unittest.mock.patch.object(UPLOAD_MEDIA.S3Client, "unchanged", mutate_before_put):
            with contextlib.redirect_stdout(io.StringIO()):
                with self.assertRaisesRegex(UPLOAD_MEDIA.UploadError, "differs from its size or SHA-256"):
                    UPLOAD_MEDIA.upload(self.content)
        self.assertEqual(FakeS3.puts, [])

    def test_an_export_without_media_needs_no_bucket(self):
        (self.content / "manifest.json").write_text('{"files": []}')
        env = {k: v for k, v in os.environ.items() if not k.startswith("MEDIA_S3_")}
        run = subprocess.run([sys.executable, str(SCRIPT), str(self.content)], env=env, text=True, capture_output=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(FakeS3.puts, [])

    def test_manifest_mismatch_uploads_nothing(self):
        path = self.content / "media" / "2026/12/photo.png"
        path.write_bytes(b"changed without updating the manifest")
        result = self.run_upload()
        self.assertEqual(result.returncode, 1)
        self.assertIn("differs from its size or SHA-256", result.stderr)
        self.assertEqual(FakeS3.puts, [])

    def test_media_directory_link_uploads_nothing(self):
        outside = Path(self.temp.name) / "outside"
        shutil.move(str(self.content / "media"), outside)
        os.symlink(outside, self.content / "media")
        result = self.run_upload()
        self.assertEqual(result.returncode, 1)
        self.assertIn("outside the content directory", result.stderr)
        self.assertEqual(FakeS3.puts, [])


if __name__ == "__main__":
    unittest.main()
