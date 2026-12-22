#!/usr/bin/env python3
"""Seed a local Sill with what this theme needs to be looked at.

Creates or refreshes, through the admin API:
  - the test page /theme-test/, holding one of each page section;
  - placeholder sections on the home page (real copy is the content issue's job);
  - the header menu (location "main") and the footer menu (location "footer");
  - the footer text global.

Usage:
  SILL_API=http://127.0.0.1:8080 SILL_EMAIL=admin@example.test SILL_PASSWORD=... \
    python3 scripts/seed-local.py

Only for a local development database: it replaces the home page body and both
menus in the default language.
"""
import hashlib
import json
import os
import struct
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zlib

API = os.environ.get("SILL_API", "").rstrip("/")
EMAIL = os.environ.get("SILL_EMAIL", "")
PASSWORD = os.environ.get("SILL_PASSWORD", "")
LANG = os.environ.get("SILL_LANG", "en")
REPO = "https://github.com/sillcms/sill"
DOCS = "/docs/"

if not (API and EMAIL and PASSWORD):
    sys.exit("set SILL_API, SILL_EMAIL and SILL_PASSWORD (see the docstring)")

cookie = ""


def call(method, path, body=None, headers=None, raw=None, content_type="application/json"):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(API + "/api/v1/admin" + path, data=data, method=method)
    req.add_header("x-cms-csrf", "1")
    if data is not None:
        req.add_header("content-type", content_type)
    if cookie:
        req.add_header("cookie", cookie)
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req) as res:
            text = res.read().decode() or "null"
            return json.loads(text), res.headers
    except urllib.error.HTTPError as err:
        sys.exit(f"{method} {path}: {err.code} {err.read().decode()[:600]}")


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


def png(width, height, rgb):
    """A flat-colour PNG, so the logo strip has images without shipping any."""
    row = b"\x00" + bytes(rgb) * width
    raw = zlib.compress(row * height)

    def chunk(kind, payload):
        return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", raw) + chunk(b"IEND", b"")


def logo_image(name, rgb):
    digest = hashlib.sha256(png(240, 80, rgb)).hexdigest()
    alt = name.rsplit(".", 1)[0].replace("-", " ").title()
    offset = 0
    while True:
        query = urllib.parse.urlencode({"q": name, "type": "image", "limit": 100, "offset": offset})
        found, _ = call("GET", f"/media?{query}")
        items = found.get("data", [])
        for item in items:
            if item.get("sha256") == digest and item.get("url"):
                return {"src": item["url"], "alt": item.get("alt") or alt, "width": 240, "height": 80}
        if len(items) < 100:
            break
        offset += len(items)
    return upload(name, rgb, alt)


def upload(name, rgb, alt):
    boundary = uuid.uuid4().hex
    body = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{name}\"\r\n"
        "Content-Type: image/png\r\n\r\n"
    ).encode() + png(240, 80, rgb) + f"\r\n--{boundary}--\r\n".encode()
    media, _ = call("POST", "/media", raw=body, content_type=f"multipart/form-data; boundary={boundary}")
    media = media.get("data", media)
    return {"src": media["url"], "alt": alt, "width": 240, "height": 80}


def block(text, style="normal"):
    return {"_type": "block", "style": style, "children": [{"_type": "span", "text": text}], "markDefs": []}


def test_body(logos):
    return [
        {"_type": "sectionHero", "heading": "Placeholder hero heading", "subheading": "One short line of placeholder text under the heading.",
         "buttons": [{"text": "Read the docs", "href": DOCS}, {"text": "GitHub", "href": REPO}]},
        {"_type": "sectionColumns", "columns": [
            {"blocks": [block("Column one", "h3"), block("Placeholder text for the first column.")]},
            {"blocks": [block("Column two", "h3"), block("Placeholder text for the second column.")]},
        ]},
        {"_type": "sectionCards", "heading": "Cards heading", "cards": [
            {"title": "Linked card", "text": "Placeholder card text.", "href": DOCS},
            {"title": "Second card", "text": "Placeholder card text."},
            {"title": "Third card", "text": "Placeholder card text."},
        ]},
        {"_type": "sectionCards", "heading": "Cards on ink", "settings": {"background": "dark"}, "cards": [
            {"title": "Dark tile", "text": "Placeholder card text.", "href": DOCS},
            {"title": "Another tile", "text": "Placeholder card text."},
        ]},
        {"_type": "sectionCta", "heading": "Call to action heading", "text": "Placeholder text for the call to action.",
         "button": {"text": "Read the docs", "href": DOCS}},
        {"_type": "sectionCta", "heading": "Accent call to action", "text": "Placeholder text on violet.", "style": "accent",
         "button": {"text": "Star on GitHub", "href": REPO}},
        {"_type": "sectionFaq", "heading": "Questions", "items": [
            {"question": "Placeholder question one?", "answer": [block("Placeholder answer.")]},
            {"question": "Placeholder question two?", "answer": [block("Placeholder answer.")]},
        ]},
        {"_type": "sectionQuote", "quote": "A short placeholder quote that runs to about two lines.", "name": "A. Person", "role": "Role, Organisation"},
        {"_type": "sectionLogos", "heading": "Logos", "logos": logos},
        {"_type": "sectionInstall", "heading": "Install", "intro": "Placeholder intro for the install command.",
         "commands": [{"label": "Run it locally", "command": "docker compose --profile app up -d --build"}]},
        {"_type": "sectionComparison", "heading": "Comparison", "intro": "Placeholder intro for the comparison table.",
         "columns": [{"heading": "Static site generator"}, {"heading": "Headless CMS"}, {"heading": "Sill", "highlighted": True}],
         "rows": [
             {"label": "The website", "cells": [{"value": "text", "text": "You build it"}, {"value": "text", "text": "You build and host it"}, {"value": "text", "text": "Themes, rendered for you"}]},
             {"label": "Editing", "note": "A short note", "cells": [{"value": "no"}, {"value": "yes"}, {"value": "yes"}]},
             {"label": "Self-hosting", "cells": [{"value": "yes"}, {"value": "partial"}, {"value": "yes"}]},
         ]},
        {"_type": "sectionCards", "heading": "Muted band", "settings": {"background": "muted", "spacing": "large"}, "cards": [
            {"title": "Card on sand", "text": "Placeholder card text."},
            {"title": "Another card", "text": "Placeholder card text."},
        ]},
    ]


def home_body():
    return [
        {"_type": "sectionHero", "heading": "Placeholder home headline", "alignment": "center",
         "subheading": "One placeholder line about the product. The real copy comes with the content issue.",
         "buttons": [{"text": "Read the quick start", "href": DOCS}]},
        {"_type": "sectionCards", "heading": "Placeholder section heading", "cards": [
            {"title": "First point", "text": "Placeholder card text."},
            {"title": "Second point", "text": "Placeholder card text."},
            {"title": "Third point", "text": "Placeholder card text."},
        ]},
        {"_type": "sectionCta", "heading": "Run Sill on your own machine.", "text": "Placeholder text. Sill is in early access.",
         "button": {"text": "Read the docs", "href": DOCS}},
    ]


def find_page(slug):
    found, _ = call("GET", f"/entries?type=page&lang={LANG}&q={slug}")
    for item in found.get("data", []):
        if item.get("slug") == slug:
            return item
    return None


def save_published(entry_id, body, title):
    current, headers = call("GET", f"/entries/{entry_id}")
    etag = headers.get("ETag")
    current = current.get("data", current)
    update = {k: current[k] for k in ("type", "lang", "slug", "title") if k in current}
    update.update({"title": title, "body": body})
    _, headers = call("PUT", f"/entries/{entry_id}", update, {"If-Match": etag})
    if current.get("status") == "published":
        call("POST", f"/entries/{entry_id}/draft/publish", {}, {"If-Match": headers.get("ETag")})
    else:
        call("POST", f"/entries/{entry_id}/status", {"status": "published"})


def upsert_page(slug, title, body):
    page = find_page(slug)
    if page:
        save_published(page["id"], body, title)
        return
    created, _ = call("POST", "/entries", {"type": "page", "lang": LANG, "slug": slug, "title": title, "body": body})
    created = created.get("data", created)
    call("POST", f"/entries/{created['id']}/status", {"status": "published"})


def url(label, href, children=None):
    return {"label": label, "kind": "url", "url": href, "new_tab": False, "children": children or []}


def heading(label, children):
    return {"label": label, "kind": "heading", "children": children}


def main():
    sign_in()
    home = find_page("home")
    if not home:
        sys.exit(f"seed-local: no page with slug 'home' in language {LANG!r}; create it before seeding")
    globals_list, _ = call("GET", "/globals")
    footer = next((item for item in globals_list.get("data", []) if item.get("key") == "footer_text"), None)
    if not footer:
        sys.exit("seed-local: no 'footer_text' global; create it before seeding")
    logos = [logo_image("logo-one.png", (36, 28, 74)), logo_image("logo-two.png", (99, 71, 224)), logo_image("logo-three.png", (78, 70, 112))]
    upsert_page("theme-test", "Theme test", test_body(logos))
    save_published(home["id"], home_body(), home.get("title") or "Home")
    call("PUT", f"/menus/main/{LANG}", {"name": "Main", "items": [
        url("Features", "/features/"), url("Docs", DOCS), url("Theme test", "/theme-test/"), url("GitHub", REPO),
    ]})
    call("PUT", f"/menus/footer/{LANG}", {"name": "Footer", "items": [
        heading("Product", [url("Home", "/"), url("Features", "/features/"), url("Theme test", "/theme-test/")]),
        heading("Docs", [url("Quick start", DOCS), url("Hosting", DOCS)]),
        heading("Project", [url("GitHub", REPO), url("Contributing", REPO + "/blob/main/CONTRIBUTING.md")]),
    ]})
    values = dict(footer.get("values") or {})
    values[LANG] = "An open-source CMS in Go and Astro. MIT licensed."
    call("PUT", f"/globals/{footer['id']}", {"label": footer["label"], "type": footer["type"], "public": footer["public"], "values": values})
    print("seeded /theme-test/, the home page, the main and footer menus and the footer text")


main()
