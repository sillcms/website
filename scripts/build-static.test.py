#!/usr/bin/env python3
"""Prove interrupted static builds clean up the resources they own."""
import contextlib
import importlib.util
import os
import re
import shutil
import shlex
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


def process_group_members(pgid):
    result = subprocess.run(["ps", "-axo", "pid=,pgid="], text=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    members = []
    for line in result.stdout.splitlines():
        parts = line.split()
        if len(parts) == 2 and int(parts[1]) == pgid:
            members.append(int(parts[0]))
    return members


def process_arguments():
    result = subprocess.run(["ps", "-axo", "pid=,args="], text=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    processes = []
    for line in result.stdout.splitlines():
        parts = line.strip().split(None, 1)
        if len(parts) != 2:
            continue
        try:
            processes.append((int(parts[0]), shlex.split(parts[1])))
        except ValueError:
            continue
    return processes


def processes_containing(token):
    result = subprocess.run(["ps", "-axo", "pid=,args="], text=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    return [line.strip() for line in result.stdout.splitlines() if token in line]


def make_export(path, text):
    path.mkdir(parents=True)
    (path / BUILD_STATIC.EXPORT_MARKER).write_text(BUILD_STATIC.EXPORT_MARKER_TEXT)
    (path / "index.html").write_text(text)


def test_publication_unit(root):
    initial = root / "initial"
    staging = root / "initial-stage"
    make_export(staging, "new initial")
    with contextlib.ExitStack() as resources:
        BUILD_STATIC.publish_export(staging, initial, resources)
    if (initial / "index.html").read_text() != "new initial" or staging.exists():
        fail("initial publication did not move the complete staging export")

    make_export(staging, "replacement")
    with contextlib.ExitStack() as resources:
        BUILD_STATIC.publish_export(staging, initial, resources)
    if (initial / "index.html").read_text() != "replacement" or list(root.glob(".initial.previous-*")):
        fail("replacement did not install the new export and remove the backup")

    unmarked = root / "unmarked"
    unmarked.mkdir()
    try:
        BUILD_STATIC.validate_reusable_output(unmarked)
    except BUILD_STATIC.BuildError:
        pass
    else:
        fail("an unmarked output directory was accepted")

    restored = root / "restored"
    staging = root / "restored-stage"
    make_export(restored, "old")
    make_export(staging, "new")
    real_rename = os.rename

    def fail_staging_rename(source, target):
        if Path(source) == staging and Path(target) == restored:
            raise OSError("injected replacement failure")
        return real_rename(source, target)

    with contextlib.ExitStack() as resources:
        with unittest.mock.patch.object(BUILD_STATIC.os, "rename", fail_staging_rename):
            try:
                BUILD_STATIC.publish_export(staging, restored, resources)
            except OSError:
                pass
    if (restored / "index.html").read_text() != "old" or list(root.glob(".restored.previous-*")):
        fail("a failed replacement did not restore and keep the old export")


def test_process_group_unit():
    process = subprocess.Popen(
        ["/bin/sh", "-c", "sleep 30 & exit 0"],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    time.sleep(0.3)
    if not BUILD_STATIC.process_group_exists(process.pid):
        fail("the process-group fixture did not leave a child behind")
    BUILD_STATIC.stop_process(process)
    if BUILD_STATIC.process_group_exists(process.pid):
        fail("stop_process did not terminate a process group whose leader had exited")


def test_owned_process_group_unit():
    token = "sill-static-build-proof-" + uuid.uuid4().hex[:8]
    process = subprocess.Popen(
        ["/bin/sh", "-c", "SILL_STATIC_BUILD_OWNER=" + token + " sleep 30; exit $?"],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline and not BUILD_STATIC.owned_process_groups(token):
        time.sleep(0.05)
    groups = BUILD_STATIC.owned_process_groups(token)
    if process.pid not in groups:
        process.kill()
        process.wait()
        fail("the owned-process fixture did not keep its marked shell")
    BUILD_STATIC.stop_owned_process_groups(token)
    process.wait()
    if BUILD_STATIC.owned_process_groups(token) or BUILD_STATIC.process_group_exists(process.pid):
        fail("stop_owned_process_groups did not terminate the marked static build group")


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


def wait_for_phase_trigger(phase, tmp_root, before, process, timeout):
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
        if work_token:
            processes = process_arguments()
            if phase == "import" and any(args and args[0].endswith("/sill-cli") and any(work_token in arg for arg in args) for _, args in processes):
                return work_token
            if phase == "export" and any("build" in args and any(os.path.basename(arg) == "astro" for arg in args) and any(work_token in arg for arg in args) for _, args in processes):
                return work_token
        time.sleep(0.05)
    return ""


def interrupted_build(sill, phase, signal_number, root):
    phase_root = root / phase
    tmp_root = phase_root / "tmp"
    tmp_root.mkdir(parents=True)
    output = phase_root / "output"
    make_export(output, "previous export")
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
    work_token = wait_for_phase_trigger(phase, tmp_root, before, process, 600)
    if not work_token:
        process.kill()
        process.wait()
        fail(f"{phase}: the build never reached the interrupted operation; output was:\n" + "".join(lines))
    if phase == "database-start" and not (set(docker_prefix_containers()) - set(before)):
        process.kill()
        process.wait()
        fail("database-start: no build PostgreSQL container appeared")
    if phase == "export":
        time.sleep(2)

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
    if work_token:
        remaining = processes_containing(work_token)
        if remaining:
            fail(f"{phase}: build processes remain: {remaining}\n{text}")
    staged = list(phase_root.glob(".output.stage-*")) + list(phase_root.glob(".output.previous-*"))
    if staged:
        fail(f"{phase}: staging or backup folders remain: {staged}\n{text}")
    if (output / "index.html").read_text() != "previous export":
        fail(f"{phase}: the previous export was not kept\n{text}")
    match = re.search(r"build-static: API process group (\d+)", text)
    if match:
        members = process_group_members(int(match.group(1)))
        if members:
            fail(f"{phase}: process group members remain: {members}\n{text}")
    print(f"{phase}: interrupted build cleaned its container, processes and folders; the previous export and decoy survived", flush=True)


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
            test_publication_unit(unit)
            print("publication: initial publish, marked replacement, refusal and failure restore passed", flush=True)
            test_process_group_unit()
            print("process group: a child outliving its leader was terminated", flush=True)
            test_owned_process_group_unit()
            print("owned process group: a marked static build was terminated", flush=True)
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
