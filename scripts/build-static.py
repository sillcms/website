#!/usr/bin/env python3
"""Build the marketing site's static export from a Sill checkout.

Usage:
  SITE_URL=https://example.com MEDIA_PUBLIC_URL=https://media.example.com \
    python3 scripts/build-static.py <sill checkout> [output directory]

SITE_NOINDEX=1 marks a preview build. The script uses a throwaway PostgreSQL
container, imports content/, sets the menus and globals, waits for Sill's static
publisher, and writes the export. The output directory must not exist yet. It
removes the container, its processes and its temporary copy of Sill before it
exits.
"""
import contextlib
import json
import os
import re
import secrets
import shutil
import signal
import socket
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
TERM_GRACE = 15  # Seconds a process gets to end after SIGTERM.


class BuildError(Exception):
    pass


def run(args, cwd=None, env=None, capture=False, **options):
    try:
        result = subprocess.run(
            args,
            cwd=cwd,
            env=env,
            text=True,
            stdout=subprocess.PIPE if capture else None,
            stderr=subprocess.PIPE,
            **options,
        )
    except subprocess.TimeoutExpired:
        raise BuildError(f"{' '.join(args[:2])} timed out") from None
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


def free_ports(count):
    """Different free ports: each stays taken until all are picked."""
    with contextlib.ExitStack() as held:
        ports = []
        for _ in range(count):
            sock = held.enter_context(socket.socket())
            sock.bind(("127.0.0.1", 0))
            ports.append(sock.getsockname()[1])
        return ports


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


def wait_for_database(container, password, timeout=60):
    # A query over TCP inside the container: the image's temporary first server does not listen on TCP.
    query = [
        "docker", "exec", "-e", "PGPASSWORD=" + password, container,
        "psql", "-h", "127.0.0.1", "-U", "cms", "-d", "build", "-w", "-tAc", "SELECT 1",
    ]
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            if subprocess.run(query, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10).returncode == 0:
                return
        except subprocess.TimeoutExpired:
            pass
        time.sleep(0.5)
    raise BuildError("the throwaway PostgreSQL database did not become ready")


def wait_for_port(host, port, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with socket.create_connection((host, port), timeout=1):
                return
        except OSError:
            time.sleep(0.5)
    raise BuildError("the throwaway PostgreSQL TCP endpoint did not accept a connection")


@contextlib.contextmanager
def interrupts_held():
    """Ctrl+C and SIGTERM sent during the block arrive right after it."""
    previous = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGINT, signal.SIGTERM})
    try:
        yield
    finally:
        signal.pthread_sigmask(signal.SIG_SETMASK, previous)


def ensure_image(image):
    known = subprocess.run(["docker", "image", "inspect", image], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if known.returncode:
        run(["docker", "pull", image])


def start_postgres(resources):
    name = "sill-static-" + uuid.uuid4().hex[:16]
    password = secrets.token_hex(16)
    ensure_image(POSTGRES_IMAGE)
    resources.callback(cleanup_resource, "the PostgreSQL container", lambda: stop_postgres(name))
    # Docker finishes a create whose client was stopped, possibly after the
    # cleanup looked for the container. So the create runs to its end, in a
    # session that a terminal's Ctrl+C does not reach.
    with interrupts_held():
        run([
            "docker", "create", "--pull", "never", "--rm", "--name", name,
            "-e", "POSTGRES_USER=cms",
            "-e", "POSTGRES_PASSWORD=" + password,
            "-e", "POSTGRES_DB=build",
            "-p", "127.0.0.1::5432",
            POSTGRES_IMAGE,
        ], capture=True, timeout=60, start_new_session=True)
    run(["docker", "start", name])
    line = run(["docker", "port", name, "5432/tcp"], capture=True).strip().splitlines()[0]
    host, port_text = line.rsplit(":", 1)
    if not host or not port_text.isdigit():
        raise BuildError("could not read the throwaway PostgreSQL TCP endpoint")
    port = int(port_text)
    wait_for_database(name, password)
    wait_for_port(host, port)
    return f"postgres://cms:{password}@{host}:{port}/build?sslmode=disable"


def stop_postgres(container):
    try:
        subprocess.run(["docker", "stop", container], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
    except subprocess.TimeoutExpired:
        pass
    subprocess.run(["docker", "rm", "-f", container], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)


def session_processes(session):
    """PIDs in the session, which children keep after their parent exits."""
    listing = subprocess.run(["ps", "-axo", "pid="], text=True, stdout=subprocess.PIPE, timeout=10, check=True).stdout
    pids = set()
    for pid in map(int, listing.split()):
        try:
            if os.getsid(pid) == session:
                pids.add(pid)
        except OSError:
            pass
    return pids


def stop_session(process):
    process.terminate()  # Does not depend on the process list below.
    try:
        stop_listed(process)
    except (OSError, subprocess.SubprocessError):
        stop_group(process)
        raise


def stop_listed(process):
    for signum, grace in ((signal.SIGTERM, TERM_GRACE), (signal.SIGKILL, 5)):
        signalled = set()
        deadline = time.monotonic() + grace
        while time.monotonic() < deadline:
            process.poll()  # Reaps the leader, which would otherwise stay listed.
            pids = session_processes(process.pid)
            if not pids:
                return
            for pid in pids - signalled:
                try:
                    os.kill(pid, signum)
                except ProcessLookupError:
                    pass
            signalled |= pids
            time.sleep(0.1)
    raise BuildError("a build process did not exit")


def stop_group(process):
    """Without a process list only the server's own group is known, not children that left it."""
    try:
        process.wait(timeout=TERM_GRACE)
    except subprocess.TimeoutExpired:
        pass
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    process.wait(timeout=5)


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


def hide_empty_blog(staging):
    """Drop the blog index and what points to it until a post is published.

    Sill builds the index even without posts. Posts are written beside it, so the
    first one brings the page back.
    """
    blog = staging / "blog"
    if [item.name for item in blog.iterdir()] != ["index.html"]:
        return
    shutil.rmtree(blog)
    sitemap = staging / "sitemap-en.xml"
    xml, removed = re.subn(r"\s*<url>\s*<loc>[^<]*/blog/</loc>.*?</url>", "", sitemap.read_text(), flags=re.S)
    if removed != 1:
        raise BuildError(f"sitemap-en.xml has {removed} entries for the empty blog index, not 1")
    sitemap.write_text(xml)
    redirects = staging / "_redirects"
    lines = redirects.read_text().splitlines(keepends=True)
    redirects.write_text("".join(line for line in lines if line.split()[1:2] != ["/blog/"]))
    feed = staging / "rss-en.xml"
    feed.write_text(feed.read_text().replace("/blog/</link>", "/</link>"))


def first_rule_end(lines):
    """Index of the line after the first _headers rule: a blank or unindented line ends it."""
    for index in range(1, len(lines)):
        if not lines[index].startswith((" ", "\t")):
            return index
    return len(lines)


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
    end = first_rule_end(lines)
    headers.write_text("\n".join(lines[:end] + security + lines[end:]) + "\n")


def has_media(content):
    try:
        manifest = json.loads((content / "manifest.json").read_text())
    except (OSError, json.JSONDecodeError) as err:
        raise BuildError(f"could not read manifest.json: {err}")
    return any(item.get("path", "").startswith("media/") for item in manifest.get("files", []))


def validate_environment(content):
    site_url = os.environ.get("SITE_URL", "")
    media_public_url = os.environ.get("MEDIA_PUBLIC_URL", "")
    if not site_url:
        raise BuildError("set SITE_URL to the site's public address")
    if not media_public_url:
        if has_media(content):
            raise BuildError("content/ has media files: set MEDIA_PUBLIC_URL to the public media address")
        media_public_url = site_url
    site_url = absolute_http_url("SITE_URL", site_url)
    media_public_url = absolute_http_url("MEDIA_PUBLIC_URL", media_public_url)
    noindex = os.environ.get("SITE_NOINDEX", "")
    if noindex not in ("", "1"):
        raise BuildError('SITE_NOINDEX must be "1" or unset')
    return site_url, media_public_url, noindex


def refuse_existing_output(output):
    if os.path.lexists(output):
        raise BuildError(f"{output} already exists; delete it or name another output folder")


def interrupted(signum, frame):
    raise KeyboardInterrupt


def main():
    signal.signal(signal.SIGTERM, interrupted)
    if len(sys.argv) not in (2, 3):
        raise BuildError("usage: scripts/build-static.py <sill checkout> [output directory]")
    repo = Path(__file__).resolve().parent.parent
    source = Path(sys.argv[1]).resolve()
    # Not resolve(): a symlink given as the output must be seen, not followed.
    output = Path(sys.argv[2]).absolute() if len(sys.argv) == 3 else repo / "static-export"
    if not (source / "api" / "cmd" / "server").is_dir() or not (source / "web" / "package.json").is_file():
        raise BuildError(f"not a Sill checkout: {source}")
    refuse_existing_output(output)
    site_url, media_public_url, noindex = validate_environment(repo / "content")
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

        api_port, site_port = free_ports(2)
        api_url = f"http://127.0.0.1:{api_port}"
        front_url = f"http://127.0.0.1:{site_port}"
        static_dir = work / "static-output"
        server_tmp = work / "server-tmp"
        server_tmp.mkdir()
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
            "STATIC_BUILD_CMD": "bun run build",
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
                process_resources.callback(cleanup_resource, "the Sill processes", lambda: stop_session(process))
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
        hide_empty_blog(staging)
        append_headers(staging, media_public_url)
        refuse_existing_output(output)
        os.rename(staging, output)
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
