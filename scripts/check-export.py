#!/usr/bin/env python3
import importlib.util
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("build_static", REPO / "scripts" / "build-static.py")
BUILD_STATIC = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILD_STATIC)


def fail(message):
    print(f"check-export: {message}", file=sys.stderr)
    sys.exit(1)


def first_headers_block(lines):
    if not lines or lines[0] != "/*":
        fail("_headers does not start with its /* rule")
    try:
        end = lines.index("", 1)
    except ValueError:
        fail("_headers has an unterminated first rule")
    return lines[1:end], lines[end + 1:]


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("preview", "production"):
        fail("usage: scripts/check-export.py <export directory> <preview|production>")
    root = Path(sys.argv[1])
    mode = sys.argv[2]
    for required in ("index.html", "404.html", "_headers", "robots.txt", BUILD_STATIC.EXPORT_MARKER):
        if not (root / required).is_file():
            fail(f"the export has no {required}")

    headers = (root / "_headers").read_text()
    lines = headers.splitlines()
    if lines.count("/*") != 1:
        fail("_headers must have exactly one /* rule")
    if "unsafe-inline" in headers:
        fail("unsafe-inline must not be in the Content Security Policy")
    first, rest = first_headers_block(lines)
    if not any(line.strip().startswith("Content-Security-Policy:") for line in first):
        fail("the catch-all rule has no Content-Security-Policy")

    robots = (root / "robots.txt").read_text()
    if mode == "preview":
        if robots != "User-agent: *\nDisallow: /\n":
            fail("preview robots.txt does not disallow the whole site")
        if not any(line.strip() == "X-Robots-Tag: noindex, nofollow" for line in first):
            fail("preview noindex is missing from the catch-all rule")
        if any("noindex" in line.lower() for line in rest):
            fail("preview noindex appears outside the catch-all rule")
    else:
        if "noindex" in headers.lower():
            fail("production _headers contains noindex")
        first_group = robots.split("\n\n", 1)[0].splitlines()
        if "User-agent: *" not in first_group or "Allow: /" not in first_group or "Disallow: /" in first_group:
            fail("production robots.txt does not allow the catch-all crawler group")


if __name__ == "__main__":
    main()
