#!/usr/bin/env python3
"""Build the marketing site's static export from a Sill checkout.

Usage:
  SITE_URL=https://example.com MEDIA_PUBLIC_URL=https://media.example.com \
    python3 scripts/build-static.py <sill checkout> [output directory]

SITE_NOINDEX=1 marks a preview build. The script uses a throwaway PostgreSQL
container, imports content/, sets the menus and globals, waits for Sill's static
publisher, and writes the export. It removes the container, the API process and
its temporary copy of Sill before it exits.
"""
import contextlib
import os
import re
import secrets
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

POSTGRES_IMAGE = "postgres:17@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9"
FOOTER_TEXT = "An open-source CMS in Go and Astro. MIT licensed. In early access."
EXPORT_MARKER = ".sill-static-export"
EXPORT_MARKER_TEXT = "sill static export v1\n"


class BuildError(Exception):
    pass


def run(args, cwd=None, env=None, capture=False):
    result = subprocess.run(
        args,
        cwd=cwd,
        env=env,
        text=True,
        stdout=subprocess.PIPE if capture else None,
        stderr=subprocess.PIPE,
    )
    if result.returncode:
        detail = (result.stderr or "").strip()[-2000:]
        raise BuildError(f"{' '.join(args[:2])} failed" + (f": {detail}" if detail else ""))
    if capture:
        return result.stdout or ""
    return ""


def absolute_http_url(name, value):
    try:
        parsed = urllib.parse.urlsplit(value)
    except ValueError:
        raise BuildError(f"{name} is not a URL")
    if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise BuildError(f"{name} must be an absolute http(s) URL without credentials, query or fragment")
    return value.rstrip("/")


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_http(url, process, timeout=90):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise BuildError(f"the Sill API exited with status {process.returncode}")
        try:
            with urllib.request.urlopen(url, timeout=2) as response:
                if response.status < 500:
                    return
        except (urllib.error.URLError, TimeoutError):
            pass
        time.sleep(0.5)
    raise BuildError(f"timed out waiting for {url}")


def copy_sill(source, target):
    for name in ("api", "web"):
        shutil.copytree(
            source / name,
            target / name,
            ignore=shutil.ignore_patterns("node_modules", "dist", ".astro", ".git"),
        )


def remove_tree(path):
    if os.path.lexists(path):
        shutil.rmtree(path)


def cleanup_resource(label, cleanup):
    try:
        cleanup()
    except Exception as err:
        print(f"build-static: warning: could not clean up {label}: {err}", file=sys.stderr)


def wait_for_database(host, port, timeout=60):
    deadline = time.monotonic() + timeout
    ssl_request = struct.pack("!II", 8, 80877103)
    while time.monotonic() < deadline:
        try:
            with socket.create_connection((host, port), timeout=1) as sock:
                sock.settimeout(1)
                sock.sendall(ssl_request)
                if sock.recv(1) in (b"S", b"N"):
                    return
        except OSError:
            pass
        time.sleep(0.5)
    raise BuildError("the throwaway PostgreSQL TCP endpoint did not become ready")


def start_postgres(resources):
    name = "sill-static-" + uuid.uuid4().hex[:16]
    password = secrets.token_hex(16)
    created = run([
        "docker", "create", "--rm", "--name", name,
        "-e", "POSTGRES_USER=cms",
        "-e", "POSTGRES_PASSWORD=" + password,
        "-e", "POSTGRES_DB=build",
        "-p", "127.0.0.1::5432",
        POSTGRES_IMAGE,
    ], capture=True).strip()
    container = created.splitlines()[-1].strip() if created else ""
    if not re.fullmatch(r"[0-9a-f]{64}", container):
        raise BuildError("docker create did not return a PostgreSQL container ID")
    resources.callback(cleanup_resource, "the PostgreSQL container", lambda: stop_postgres(container))
    run(["docker", "start", container])
    line = run(["docker", "port", container, "5432/tcp"], capture=True).strip().splitlines()[0]
    host, port_text = line.rsplit(":", 1)
    if not host or not port_text.isdigit():
        raise BuildError("could not read the throwaway PostgreSQL TCP endpoint")
    port = int(port_text)
    wait_for_database(host, port)
    return f"postgres://cms:{password}@{host}:{port}/build?sslmode=disable"


def stop_postgres(container):
    try:
        subprocess.run(["docker", "stop", container], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
    except subprocess.TimeoutExpired:
        pass
    subprocess.run(["docker", "rm", "-f", container], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)


def process_group_exists(pgid):
    result = subprocess.run(
        ["ps", "-axo", "pgid=,stat="],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        timeout=5,
    )
    for line in result.stdout.splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[0].isdigit() and int(parts[0]) == pgid and not parts[1].startswith("Z"):
            return True
    return False


def stop_process_groups(pgids, reap=lambda: None):
    for pgid in pgids:
        try:
            os.killpg(pgid, signal.SIGTERM)
        except ProcessLookupError:
            pass
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        reap()
        if not any(process_group_exists(pgid) for pgid in pgids):
            return
        time.sleep(0.1)
    for pgid in pgids:
        try:
            os.killpg(pgid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        reap()
        if not any(process_group_exists(pgid) for pgid in pgids):
            return
        time.sleep(0.1)
    reap()
    if any(process_group_exists(pgid) for pgid in pgids):
        raise BuildError("an owned process group did not exit")


def stop_process(process):
    process.poll()
    stop_process_groups({process.pid}, process.poll)


def owned_process_groups(token):
    result = subprocess.run(
        ["ps", "-axo", "pgid=,args="],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        timeout=5,
    )
    groups = set()
    for line in result.stdout.splitlines():
        parts = line.strip().split(None, 1)
        if len(parts) == 2 and token in parts[1] and parts[0].isdigit():
            groups.add(int(parts[0]))
    return groups


def stop_owned_process_groups(token):
    stop_process_groups(owned_process_groups(token))


def extract_token(output):
    match = re.search(r"(?m)^token: (cms_\S+)$", output)
    if not match:
        raise BuildError("sill user create did not return a bootstrap token")
    return match.group(1)


def output_html(root, name):
    path = root / "current" / name
    try:
        return path.read_text(errors="replace")
    except OSError:
        return ""


def wait_for_export(static_dir, process, timeout=660):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise BuildError(f"the Sill API exited with status {process.returncode} before the export finished")
        html = output_html(static_dir, "index.html")
        if FOOTER_TEXT in html and 'href="/features/"' in html:
            return
        time.sleep(2)
    raise BuildError("timed out waiting for the static build that includes the imported content and menus")


def copy_export(static_dir, staging):
    current = static_dir / "current"
    if not current.exists():
        raise BuildError("the static build finished without STATIC_OUTPUT_DIR/current")
    shutil.copytree(current, staging, symlinks=False)
    for required in ("index.html", "404.html", "_headers", "_redirects"):
        if not (staging / required).is_file():
            raise BuildError(f"the static export has no {required}")


def append_headers(staging, media_public_url):
    parsed = urllib.parse.urlsplit(media_public_url)
    origin = urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, "", "", ""))
    template = (Path(__file__).resolve().parent.parent / "deploy" / "headers.template").read_text()
    block = template.replace("{{MEDIA_ORIGIN}}", origin).splitlines()
    if not block or block[0] != "/*":
        raise BuildError("the response header template must start with a /* rule")
    security = [line for line in block[1:] if line.strip()]
    if any("'unsafe-inline'" in line for line in security):
        raise BuildError("the response header template contains unsafe-inline")
    headers = staging / "_headers"
    lines = headers.read_text().splitlines()
    if not lines or lines[0] != "/*":
        raise BuildError("Sill's generated _headers does not start with its /* rule")
    try:
        end = lines.index("", 1)
    except ValueError:
        raise BuildError("Sill's generated _headers has an unterminated first rule")
    headers.write_text("\n".join(lines[:end] + security + lines[end:]) + "\n")


def validate_environment():
    site_url = os.environ.get("SITE_URL", "")
    media_public_url = os.environ.get("MEDIA_PUBLIC_URL", "")
    if not site_url:
        raise BuildError("set SITE_URL to the site's public address")
    if not media_public_url:
        raise BuildError("set MEDIA_PUBLIC_URL to the public media address")
    site_url = absolute_http_url("SITE_URL", site_url)
    media_public_url = absolute_http_url("MEDIA_PUBLIC_URL", media_public_url)
    noindex = os.environ.get("SITE_NOINDEX", "")
    if noindex not in ("", "1"):
        raise BuildError('SITE_NOINDEX must be "1" or unset')
    return site_url, media_public_url, noindex


def validate_reusable_output(output):
    if not os.path.lexists(output):
        return
    if output.is_symlink() or not output.is_dir():
        raise BuildError(f"output path is not an export directory: {output}")
    try:
        marker = (output / EXPORT_MARKER).read_bytes()
    except OSError:
        marker = b""
    if marker != EXPORT_MARKER_TEXT.encode():
        raise BuildError(f"output directory was not written by this script: {output}")


def restore_or_remove_backup(backup, output):
    if not os.path.lexists(backup):
        return
    if os.path.lexists(output):
        remove_tree(backup)
    else:
        os.rename(backup, output)


def publish_export(staging, output, resources):
    validate_reusable_output(output)
    if not os.path.lexists(output):
        os.rename(staging, output)
        return
    backup = output.parent / (".%s.previous-%s" % (output.name, uuid.uuid4().hex[:8]))
    resources.callback(cleanup_resource, "the previous export", lambda: restore_or_remove_backup(backup, output))
    os.rename(output, backup)
    os.rename(staging, output)


def interrupted(signum, frame):
    raise KeyboardInterrupt


def main():
    signal.signal(signal.SIGTERM, interrupted)
    if len(sys.argv) not in (2, 3):
        raise BuildError("usage: scripts/build-static.py <sill checkout> [output directory]")
    repo = Path(__file__).resolve().parent.parent
    source = Path(sys.argv[1]).resolve()
    output = Path(sys.argv[2]).resolve() if len(sys.argv) == 3 else repo / "static-export"
    if not (source / "api" / "cmd" / "server").is_dir() or not (source / "web" / "package.json").is_file():
        raise BuildError(f"not a Sill checkout: {source}")
    validate_reusable_output(output)
    site_url, media_public_url, noindex = validate_environment()
    for command in ("docker", "go", "bun"):
        if not shutil.which(command):
            raise BuildError(f"missing command: {command}")

    staging = output.parent / (".%s.stage-%s" % (output.name, uuid.uuid4().hex[:8]))
    with contextlib.ExitStack() as resources:
        work = Path(tempfile.mkdtemp(prefix="sill-static-work-"))
        resources.callback(cleanup_resource, "the temporary copy of Sill", lambda: remove_tree(work))
        copy_sill(source, work / "sill")
        run([str(repo / "scripts" / "run-local.sh"), str(work / "sill")])
        run(["bun", "install", "--frozen-lockfile"], cwd=work / "sill" / "web")
        go_tmp = work / "go-tmp"
        go_tmp.mkdir()
        go_env = os.environ.copy()
        go_env["GOTMPDIR"] = str(go_tmp)
        run(["go", "build", "-o", str(work / "server"), "./cmd/server"], cwd=work / "sill" / "api", env=go_env)
        run(["go", "build", "-o", str(work / "sill-cli"), "./cmd/sill"], cwd=work / "sill" / "api", env=go_env)

        print("build-static: starting PostgreSQL", flush=True)
        database_url = start_postgres(resources)
        cli_env = os.environ.copy()
        cli_env.update({
            "DATABASE_URL": database_url,
            "SITE_URL": site_url,
            "MEDIA_PUBLIC_URL": media_public_url,
            "SITE_NOINDEX": noindex,
        })
        entries = repo / "content" / "entries.jsonl"
        print("build-static: importing content", flush=True)
        run([str(work / "sill-cli"), "entries", "import", "--dry-run", str(entries)], cwd=work, env=cli_env)
        created = run(
            [str(work / "sill-cli"), "user", "create", "--email", "build@static.invalid", "--name", "Static build", "--role", "administrator"],
            cwd=work,
            env=cli_env,
            capture=True,
        )
        token = extract_token(created)
        run([str(work / "sill-cli"), "entries", "import", str(entries)], cwd=work, env=cli_env)

        api_port = free_port()
        site_port = free_port()
        api_url = f"http://127.0.0.1:{api_port}"
        front_url = f"http://127.0.0.1:{site_port}"
        static_dir = work / "static-output"
        server_tmp = work / "server-tmp"
        server_tmp.mkdir()
        build_token = "sill-static-build-" + uuid.uuid4().hex[:16]
        server_env = os.environ.copy()
        server_env.update({
            "APP_ENV": "production",
            "DATABASE_URL": database_url,
            "SESSION_ENCRYPTION_KEY": secrets.token_hex(32),
            "LISTEN_ADDR": f"127.0.0.1:{api_port}",
            "SITE_LISTEN_ADDR": f"127.0.0.1:{site_port}",
            "RENDER_ORIGIN_URL": "http://127.0.0.1:1",
            "ADMIN_URL": api_url,
            "SITE_URL": site_url,
            "MEDIA_PUBLIC_URL": media_public_url,
            "SITE_NOINDEX": noindex,
            "SITE_THEME": "sill-site",
            "SITE_RENDER_MODE": "static",
            "PUBLISHERS": "static",
            "STATIC_OUTPUT_DIR": str(static_dir),
            "WEB_DIR": str(work / "sill" / "web"),
            "CMS_API_URL": api_url,
            "CMS_MEDIA_URL": front_url,
            "MEDIA_DRIVER": "local",
            "MEDIA_DIR": str(work / "media"),
            "EXPORT_DIR": str(work / "exports"),
            "BACKUP_DIR": str(work / "backups"),
            "DEPLOY_DEBOUNCE": "1s",
            "LOG_FORMAT": "text",
            "ASTRO_TELEMETRY_DISABLED": "1",
            "STATIC_BUILD_CMD": "SILL_STATIC_BUILD_OWNER=" + build_token + " bun run build; exit $?",
            "TMPDIR": str(server_tmp),
        })
        log_path = work / "server.log"
        try:
            with log_path.open("wb") as log, contextlib.ExitStack() as process_resources:
                process = subprocess.Popen(
                    [str(work / "server")],
                    cwd=work,
                    env=server_env,
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    stdin=subprocess.DEVNULL,
                    start_new_session=True,
                )
                process_resources.callback(cleanup_resource, "the static build process group", lambda: stop_owned_process_groups(build_token))
                process_resources.callback(cleanup_resource, "the Sill process group", lambda: stop_process(process))
                print(f"build-static: API process group {process.pid}", flush=True)
                wait_http(api_url + "/readyz", process)
                content_env = os.environ.copy()
                content_env.update({"SILL_API": api_url, "SILL_TOKEN": token})
                run(["python3", str(repo / "scripts" / "build-content.py")], cwd=repo, env=content_env)
                print("build-static: waiting for static export", flush=True)
                wait_for_export(static_dir, process)
        except Exception:
            try:
                tail = log_path.read_text(errors="replace")[-4000:]
            except OSError:
                tail = ""
            if tail:
                print("--- Sill server log tail ---\n" + tail, file=sys.stderr)
            raise

        resources.callback(cleanup_resource, "the staging export", lambda: remove_tree(staging))
        copy_export(static_dir, staging)
        append_headers(staging, media_public_url)
        (staging / EXPORT_MARKER).write_text(EXPORT_MARKER_TEXT)
        publish_export(staging, output, resources)
        print(f"build-static: wrote {output}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except BuildError as err:
        print(f"build-static: {err}", file=sys.stderr)
        sys.exit(1)
    except KeyboardInterrupt:
        print("build-static: interrupted", file=sys.stderr)
        sys.exit(130)
