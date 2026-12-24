#!/usr/bin/env python3
"""Prove interrupted static builds clean up the resources they own."""
import contextlib
import importlib.util
import json
import os
import shlex
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import unittest.mock
import uuid
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "scripts" / "build-static.py"
RESET_SIGINT = "import os,signal,sys; signal.signal(signal.SIGINT, signal.SIG_DFL); os.execv(sys.executable, [sys.executable] + sys.argv[1:])"
SPEC = importlib.util.spec_from_file_location("build_static", SCRIPT)
BUILD_STATIC = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILD_STATIC)


def fail(message):
    raise AssertionError(message)


def docker_prefix_containers(running_only=False):
    result = subprocess.run(
        ["docker", "ps"] + ([] if running_only else ["-a"]) + ["--no-trunc", "--format", "{{.ID}} {{.Names}}"],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if result.returncode:
        fail("docker ps failed: " + result.stderr.strip())
    rows = {}
    for line in result.stdout.splitlines():
        container_id, name = line.split(" ", 1)
        if name.startswith("sill-static-"):
            rows[name] = container_id
    return rows


def process_arguments(token):
    result = subprocess.run(["ps", "-axo", "pid=,args="], text=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    processes = []
    for line in result.stdout.splitlines():
        parts = line.strip().split(None, 1)
        # Only the build's own lines are parsed.
        if len(parts) != 2 or token not in parts[1]:
            continue
        try:
            processes.append((int(parts[0]), shlex.split(parts[1])))
        except ValueError:
            continue
    return processes


def test_output_refusal_unit(root):
    sill = root / "sill"
    (sill / "api" / "cmd" / "server").mkdir(parents=True)
    (sill / "web").mkdir()
    (sill / "web" / "package.json").write_text("{}")
    (root / "file").write_text("keep")
    (root / "folder").mkdir()
    (root / "link").symlink_to(root / "folder")
    (root / "dangling").symlink_to(root / "nowhere")
    for name in ("file", "folder", "link", "dangling"):
        result = subprocess.run(
            [sys.executable, str(SCRIPT), str(sill), str(root / name)],
            env={"PATH": ""}, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        if result.returncode != 1 or "delete it or name another" not in result.stderr:
            fail(f"an existing output {name} was not refused: {result.stderr}")
    if (root / "file").read_text() != "keep" or not (root / "link").is_symlink():
        fail("a refused output was changed")


def test_header_rule_unit():
    lines = ["/*", "  A: 1", "/preview/*", "  X-Robots-Tag: noindex"]
    if BUILD_STATIC.first_rule_end(lines) != 2:
        fail("an unindented line did not start a new header rule")


def test_empty_blog_unit(root):
    entry = "  <url>\n    <loc>https://example.com%s</loc>\n  </url>\n"
    sitemap = "<urlset>\n" + entry % "/blog/" + entry % "/features/" + "</urlset>\n"
    feed = "<channel><link>https://example.com%s</link></channel>"
    redirects = "# Managed\n/blog/page/1/ /blog/ 301\n/old/ /features/ 301\n"

    def export(name, post):
        site = root / name
        (site / "blog").mkdir(parents=True)
        (site / "blog" / "index.html").write_text("index")
        if post:
            (site / "blog" / "hello").mkdir()
        (site / "sitemap-en.xml").write_text(sitemap)
        (site / "_redirects").write_text(redirects)
        (site / "rss-en.xml").write_text(feed % "/blog/")
        BUILD_STATIC.hide_empty_blog(site)
        files = [(site / file).read_text() for file in ("sitemap-en.xml", "_redirects", "rss-en.xml")]
        return (site / "blog").exists(), files

    if export("no-posts", False) != (False, ["<urlset>\n" + entry % "/features/" + "</urlset>\n", "# Managed\n/old/ /features/ 301\n", feed % "/"]):
        fail("empty blog: the page or a pointer to it stayed, or something else went")
    if export("one-post", True) != (True, [sitemap, redirects, feed % "/blog/"]):
        fail("blog with a post: the export was changed")


def pid_running(pid):
    result = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], text=True, stdout=subprocess.PIPE)
    return bool(result.stdout.strip()) and not result.stdout.strip().startswith("Z")


def test_stop_session_unit(root):
    work = root / "work"
    work.mkdir()
    log = work / "server.log"
    log.touch()
    # The child has its own process group and outlives its parent; the reader only has the folder open.
    script = "import os, subprocess; print(subprocess.Popen(['sleep', '30'], stdout=subprocess.DEVNULL, preexec_fn=os.setpgrp).pid)"
    parent = subprocess.Popen([sys.executable, "-c", script], cwd=work, text=True, stdout=subprocess.PIPE, start_new_session=True)
    reader = subprocess.Popen(["tail", "-f", str(log)], cwd=work, stdout=subprocess.DEVNULL)
    child = int(parent.stdout.read())
    parent.wait(timeout=10)
    try:
        if not pid_running(child) or os.getpgid(child) == parent.pid:
            fail("the fixture did not leave a child in its own group behind its exited parent")
        BUILD_STATIC.stop_session(parent)
        if pid_running(child):
            fail("a child of an exited parent survived")
        if not pid_running(reader.pid):
            fail("a program that only reads the build's folder was stopped")
    finally:
        reader.kill()
        reader.wait()
        if pid_running(child):
            os.kill(child, signal.SIGKILL)


def test_stop_session_without_process_list():
    # The server and its child both ignore SIGTERM, so only the group kill ends them.
    script = "trap '' TERM; sleep 30 & echo $!; wait"
    server = subprocess.Popen(["sh", "-c", script], text=True, stdout=subprocess.PIPE, start_new_session=True)
    child = int(server.stdout.readline())
    listing, grace = BUILD_STATIC.session_processes, BUILD_STATIC.TERM_GRACE
    BUILD_STATIC.TERM_GRACE = 1
    def no_listing(session):
        raise subprocess.TimeoutExpired("ps", 10)
    BUILD_STATIC.session_processes = no_listing
    try:
        BUILD_STATIC.stop_session(server)
        fail("a failed process list was not reported")
    except subprocess.TimeoutExpired:
        time.sleep(0.2)
        if server.poll() is None or pid_running(child):
            fail("a server that ignores SIGTERM, or its child, survived a failed process list")
    finally:
        BUILD_STATIC.session_processes, BUILD_STATIC.TERM_GRACE = listing, grace
        for pid in (server.pid, child):
            with contextlib.suppress(ProcessLookupError):
                os.kill(pid, signal.SIGKILL)
        server.wait()


def end_build(process, grace=90):
    """Asks the build to clean up after itself, and ends it when it does not."""
    process.terminate()
    try:
        process.wait(timeout=grace)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()


def test_end_build_unit():
    stuck = subprocess.Popen(["sh", "-c", "trap '' TERM; echo ready; while :; do sleep 0.1; done"], text=True, stdout=subprocess.PIPE)
    stuck.stdout.readline()
    try:
        end_build(stuck, grace=1)
        if stuck.returncode != -signal.SIGKILL:
            fail(f"a build that ignores SIGTERM ended with {stuck.returncode}, want SIGKILL")
    finally:
        stuck.kill()
        stuck.wait()


def test_free_ports_unit():
    taken = set()

    class LowestFree:
        """Hands out the lowest free port, so a port released too early comes back."""
        def __enter__(self):
            return self
        def __exit__(self, *_):
            taken.discard(self.port)
        def bind(self, address):
            self.port = next(port for port in range(50000, 50010) if port not in taken)
            taken.add(self.port)
        def getsockname(self):
            return ("127.0.0.1", self.port)

    original = BUILD_STATIC.socket.socket
    BUILD_STATIC.socket.socket = LowestFree
    try:
        ports = BUILD_STATIC.free_ports(2)
    finally:
        BUILD_STATIC.socket.socket = original
    if len(set(ports)) != 2:
        fail(f"the two servers got the same port: {ports}")


def test_unreached_phase_unit(root):
    """A build that never reaches the interrupted phase still gets to clean up."""
    build = root / "build.py"
    cleaned = root / "cleaned"
    build.write_text(
        "import pathlib, signal, sys, time\n"
        f"signal.signal(signal.SIGTERM, lambda *_: (pathlib.Path({str(cleaned)!r}).touch(), sys.exit(130)))\n"
        "print('ready', flush=True)\n"
        "time.sleep(30)\n"
    )

    def never_reached(phase, tmp_root, before, process, lines, timeout):
        deadline = time.monotonic() + 10
        while "ready\n" not in lines and time.monotonic() < deadline:
            time.sleep(0.01)
        return ""

    names = globals()
    original = names["SCRIPT"], names["wait_for_phase_trigger"]
    names["SCRIPT"], names["wait_for_phase_trigger"] = build, never_reached
    try:
        interrupted_build(root, "unreached", signal.SIGINT, root)
    except AssertionError as err:
        if "never reached" not in str(err):
            raise
    else:
        fail("a phase that was never reached was not reported")
    finally:
        names["SCRIPT"], names["wait_for_phase_trigger"] = original
    if not cleaned.exists():
        fail("a build that never reached its phase was killed before it could clean up")


def test_interrupted_create(root, signal_name):
    """The interrupt lands when Docker has made the container but its client has not returned."""
    tools = root / ("docker-" + signal_name)
    tools.mkdir()
    created = tools / "created"
    shim = tools / "docker"
    # As in a terminal, SIGINT goes to the build's whole process group.
    target = '-"$(ps -o pgid= -p $PPID | tr -d " ")"' if signal_name == "INT" else "$PPID"
    shim.write_text(
        "#!/bin/sh\n"
        f'[ "$1" = create ] || exec {shlex.quote(shutil.which("docker"))} "$@"\n'
        f'{shlex.quote(shutil.which("docker"))} "$@" > {shlex.quote(str(created))} || exit\n'
        f"kill -{signal_name} {target}\n"
        f"sleep 1\ncat {shlex.quote(str(created))}\n"
    )
    shim.chmod(0o755)
    driver = (
        "import contextlib, importlib.util, signal, sys\n"
        "spec = importlib.util.spec_from_file_location('build_static', sys.argv[1])\n"
        "build = importlib.util.module_from_spec(spec)\n"
        "spec.loader.exec_module(build)\n"
        "signal.signal(signal.SIGTERM, build.interrupted)\n"
        "signal.signal(signal.SIGINT, signal.default_int_handler)\n"
        "try:\n"
        "    with contextlib.ExitStack() as resources:\n"
        "        build.start_postgres(resources)\n"
        "except KeyboardInterrupt:\n"
        "    sys.exit(130)\n"
    )
    result = subprocess.run(
        [sys.executable, "-c", driver, str(SCRIPT)],
        env={**os.environ, "PATH": f"{tools}{os.pathsep}{os.environ['PATH']}"},
        text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True, timeout=120,
    )
    container = created.read_text().strip() if created.exists() else ""
    if not container:
        fail(f"SIG{signal_name}: docker create made no container: {result.stderr}")
    left = subprocess.run(["docker", "rm", "-f", container], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout
    if left.strip():
        fail(f"SIG{signal_name} during docker create left the container behind")
    if result.returncode != 130:
        fail(f"SIG{signal_name} during docker create ended with {result.returncode}, want 130: {result.stderr}")


def start_decoy():
    name = "sill-static-proof-decoy-" + uuid.uuid4().hex[:8]
    result = subprocess.run(
        [
            "docker", "run", "-d", "--rm", "--name", name,
            "--entrypoint", "sh", BUILD_STATIC.POSTGRES_IMAGE,
            "-c", "while true; do sleep 60; done",
        ],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if result.returncode:
        fail("could not start the decoy container: " + result.stderr.strip())
    return name, result.stdout.strip()


def decoy_running(container):
    result = subprocess.run(
        ["docker", "inspect", "-f", "{{.State.Running}}", container],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    return result.stdout.strip() == "true"


def wait_for_phase_trigger(phase, tmp_root, before, process, lines, timeout):
    deadline = time.monotonic() + timeout
    work_token = ""
    while time.monotonic() < deadline:
        workdirs = list(tmp_root.glob("sill-static-work-*"))
        if workdirs:
            work_token = workdirs[0].name
        if process.poll() is not None:
            return ""
        if phase == "database-start" and set(docker_prefix_containers(running_only=True)) - set(before):
            return work_token
        # The real import is too short to catch in a process list. After the dry run's result, the signal lands in it or just before it.
        if phase == "import" and any(line.startswith("validated ") for line in lines):
            return work_token
        if work_token:
            processes = process_arguments(work_token)
            if phase == "export" and any("build" in args and any(os.path.basename(arg) == "astro" for arg in args) and any(work_token in arg for arg in args) for _, args in processes):
                return work_token
        time.sleep(0.01)
    return ""


def test_media_address_unit(root):
    content = root / "media-address"
    content.mkdir()
    env = {k: v for k, v in os.environ.items() if k not in ("MEDIA_PUBLIC_URL", "SITE_NOINDEX")}
    env["SITE_URL"] = "https://example.com"

    def address(files, **extra):
        (content / "manifest.json").write_text(json.dumps({"files": [{"path": path} for path in files]}))
        with unittest.mock.patch.dict(os.environ, {**env, **extra}, clear=True):
            return BUILD_STATIC.validate_environment(content)[1]

    if address(["entries.jsonl", "media.jsonl"]) != "https://example.com":
        fail("media address: content without media files did not fall back to SITE_URL")
    if address(["media/a.png"], MEDIA_PUBLIC_URL="https://media.example.com") != "https://media.example.com":
        fail("media address: MEDIA_PUBLIC_URL was not used")
    try:
        address(["media/a.png"])
    except BUILD_STATIC.BuildError:
        return
    fail("media address: content with media files built without MEDIA_PUBLIC_URL")


def interrupted_build(sill, phase, signal_number, root):
    phase_root = root / phase
    tmp_root = phase_root / "tmp"
    tmp_root.mkdir(parents=True)
    output = phase_root / "output"
    before = docker_prefix_containers()
    env = os.environ.copy()
    env.update({
        "SITE_URL": "https://example.com",
        "MEDIA_PUBLIC_URL": "https://media.example.com",
        "SITE_NOINDEX": "1",
        "TMPDIR": str(tmp_root),
    })
    process = subprocess.Popen(
        [sys.executable, "-c", RESET_SIGINT, str(SCRIPT), str(sill), str(output)],
        env=env,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        start_new_session=True,
    )
    lines = []
    def read_output():
        for line in process.stdout:
            lines.append(line)

    reader = threading.Thread(target=read_output, daemon=True)
    reader.start()
    work_token = wait_for_phase_trigger(phase, tmp_root, before, process, lines, 600)
    if not work_token:
        end_build(process)
        fail(f"{phase}: the build never reached the interrupted operation; output was:\n" + "".join(lines))
    if phase == "database-start" and not (set(docker_prefix_containers()) - set(before)):
        end_build(process)
        fail("database-start: no build PostgreSQL container appeared")
    servers = [pid for pid, args in process_arguments(work_token) if args and args[0].endswith(work_token + "/server")]
    if phase == "export" and not servers:
        end_build(process)
        fail(f"{phase}: the Sill server was not found")
    print(f"{phase}: sending {signal.Signals(signal_number).name}", flush=True)
    os.kill(process.pid, signal_number)
    try:
        returncode = process.wait(timeout=90)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()
        fail(f"{phase}: the build did not exit after the interrupt")
    reader.join(timeout=5)
    text = "".join(lines)
    if returncode != 130:
        fail(f"{phase}: interrupted build exited {returncode}, want 130; output was:\n{text}")

    after = docker_prefix_containers()
    if set(after) != set(before):
        fail(f"{phase}: build containers remain or the decoy changed: before={before}, after={after}\n{text}")
    leftovers = list(tmp_root.iterdir())
    if leftovers:
        fail(f"{phase}: temporary build folders remain: {leftovers}\n{text}")
    remaining = process_arguments(work_token) + [pid for server in servers for pid in BUILD_STATIC.session_processes(server)]
    if remaining:
        fail(f"{phase}: build processes remain: {remaining}\n{text}")
    if os.path.lexists(output) or list(phase_root.glob(".output.stage-*")):
        fail(f"{phase}: an interrupted build left an output or staging folder\n{text}")
    print(f"{phase}: interrupted build cleaned its container, processes and folders", flush=True)


def main():
    if len(sys.argv) != 2:
        print("usage: scripts/build-static.test.py <sill checkout>", file=sys.stderr)
        return 1
    sill = Path(sys.argv[1]).resolve()
    root = Path(tempfile.mkdtemp(prefix="sill-static-proof-"))
    decoy_name, decoy_id = start_decoy()
    try:
        with contextlib.ExitStack() as resources:
            resources.callback(lambda: shutil.rmtree(root, ignore_errors=True))
            unit = root / "unit"
            unit.mkdir()
            test_output_refusal_unit(unit)
            print("output: an existing file, folder or symlink was refused", flush=True)
            test_media_address_unit(unit)
            test_header_rule_unit()
            test_empty_blog_unit(unit)
            test_stop_session_unit(unit)
            test_stop_session_without_process_list()
            test_end_build_unit()
            test_unreached_phase_unit(unit)
            test_free_ports_unit()
            print("processes: a child of an exited parent was stopped, a reader of the folder was not", flush=True)
            for signal_name in ("INT", "TERM"):
                test_interrupted_create(unit, signal_name)
            print("docker create: an interrupt during it left no container", flush=True)
            interrupted_build(sill, "database-start", signal.SIGINT, root)
            interrupted_build(sill, "import", signal.SIGTERM, root)
            interrupted_build(sill, "export", signal.SIGINT, root)
        if not decoy_running(decoy_id):
            fail("the similarly named decoy container was stopped")
        print("decoy: the similarly named container is still running", flush=True)
        print("build-static proof: all interruption and cleanup checks passed", flush=True)
        return 0
    finally:
        subprocess.run(["docker", "stop", decoy_id], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        shutil.rmtree(root, ignore_errors=True)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except AssertionError as err:
        print(f"build-static proof: {err}", file=sys.stderr)
        sys.exit(1)
