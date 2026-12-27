#!/usr/bin/env python3
"""Set the menus and globals of a Sill install that the marketing pages need.

The pages themselves are not written here. They come from the export in
content/ (`sill entries import content/entries.jsonl`), which is the only source
of page text: edit pages in the admin and run scripts/content-export. This script
never creates, updates or publishes a page, so running it cannot overwrite an
editorial change.

Sets, in the default language:
  - the header menu (location "main") and the footer menu (location "footer");
  - the footer_text and social_links globals.
Both are replaced with the values below each time, so run it on a fresh install
or when you want these values back.

Usage:
  SILL_API=http://127.0.0.1:8080 SILL_EMAIL=... SILL_PASSWORD=... python3 scripts/build-content.py
  SILL_API=http://127.0.0.1:8080 SILL_TOKEN=cms_... python3 scripts/build-content.py

The account needs to edit menus and globals: an administrator.
"""
import json
import os
import sys
import urllib.error
import urllib.request

API = os.environ.get("SILL_API", "").rstrip("/")
EMAIL = os.environ.get("SILL_EMAIL", "")
PASSWORD = os.environ.get("SILL_PASSWORD", "")
TOKEN = os.environ.get("SILL_TOKEN", "")
LANG = os.environ.get("SILL_LANG", "en")

REPO = "https://github.com/sillcms/sill"
DOCS = "https://sill-docs-4am.pages.dev/"
GUIDES = DOCS + "guides"
QUICK_START = DOCS + "start-here/install-with-docker/"
ROADMAP = REPO + "/issues?q=is%3Aissue+is%3Aopen+label%3Aepic"
CONTRIBUTING = REPO + "/blob/main/CONTRIBUTING.md"
SECURITY = REPO + "/security"

if not API or not (TOKEN or (EMAIL and PASSWORD)):
    sys.exit("set SILL_API and either SILL_TOKEN or SILL_EMAIL and SILL_PASSWORD (see the docstring)")

cookie = ""


def call(method, path, body=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + "/api/v1/admin" + path, data=data, method=method)
    req.add_header("x-cms-csrf", "1")
    if data is not None:
        req.add_header("content-type", "application/json")
    if TOKEN:
        req.add_header("authorization", "Bearer " + TOKEN)
    elif cookie:
        req.add_header("cookie", cookie)
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req) as res:
            return json.loads(res.read().decode() or "null"), res.headers
    except urllib.error.HTTPError as err:
        sys.exit(f"{method} {path}: {err.code} {err.read().decode()[:800]}")


def sign_in():
    global cookie
    req = urllib.request.Request(
        API + "/api/v1/admin/session",
        data=json.dumps({"email": EMAIL, "password": PASSWORD}).encode(),
        method="POST",
        headers={"content-type": "application/json", "x-cms-csrf": "1"},
    )
    with urllib.request.urlopen(req) as res:
        parts = [c.split(";")[0] for c in res.headers.get_all("set-cookie") or []]
        cookie = "; ".join(p for p in parts if not p.endswith("="))


# --- Portable Text helpers ---------------------------------------------------

def url(label, href, children=None):
    return {"label": label, "kind": "url", "url": href, "new_tab": False, "children": children or []}


def heading(label, children):
    return {"label": label, "kind": "heading", "children": children}


def set_global(items, key, value):
    for item in items:
        if item["key"] == key:
            values = dict(item.get("values") or {})
            values[LANG] = value
            call("PUT", f"/globals/{item['id']}", {"label": item["label"], "type": item["type"], "public": item["public"], "values": values})
            return
    sys.exit(f"global {key} is missing on this install")


def main():
    if not TOKEN:
        sign_in()
    call("PUT", f"/menus/main/{LANG}", {"name": "Main", "items": [
        url("Features", "/features/"), url("Docs", DOCS), url("Roadmap", ROADMAP), url("GitHub", REPO),
    ]})
    call("PUT", f"/menus/footer/{LANG}", {"name": "Footer", "items": [
        heading("Product", [url("Home", "/"), url("Features", "/features/"), url("Live or static", "/live-or-static/"),
                            url("Sill and WordPress", "/sill-vs-wordpress/"), url("Roadmap", ROADMAP)]),
        heading("Docs", [url("Quick start", QUICK_START), url("Connect agents over MCP", GUIDES + "/mcp/"),
                         url("Hosting", GUIDES + "/hosting/")]),
        heading("Project", [url("GitHub", REPO), url("Contributing", CONTRIBUTING), url("Security policy", SECURITY)]),
    ]})
    globals_list, _ = call("GET", "/globals")
    items = globals_list.get("data", [])
    set_global(items, "footer_text", "An open-source CMS in Go and Astro. MIT licensed. In early access.")
    # The footer menu already links to GitHub, so a second link would only repeat it.
    set_global(items, "social_links", [])
    print("set the main and footer menus and the footer globals")


main()
