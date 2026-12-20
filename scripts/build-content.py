#!/usr/bin/env python3
"""Create the marketing pages, menus and globals on a Sill install, through its admin API.

This is how the pages in content/ were first written. Once the export exists, the
export is the source: edit the pages in the admin, then run scripts/content-export.
Run this script only to rebuild the site from scratch on an install that has none
of these pages, or to reset a local install to the committed copy.

Creates or refreshes, all published, in the default language:
  - the pages home (/), features, live-or-static and sill-vs-wordpress, with
    their SEO title and description;
  - the header menu (location "main") and the footer menu (location "footer");
  - the footer_text and social_links globals.

Usage:
  SILL_API=http://127.0.0.1:8080 SILL_EMAIL=... SILL_PASSWORD=... python3 scripts/build-content.py

The account needs to edit and publish pages, menus and globals: an editor for the
pages and menus, an administrator for the globals.
"""
import json
import os
import sys
import urllib.error
import urllib.request

API = os.environ.get("SILL_API", "").rstrip("/")
EMAIL = os.environ.get("SILL_EMAIL", "")
PASSWORD = os.environ.get("SILL_PASSWORD", "")
LANG = os.environ.get("SILL_LANG", "en")

REPO = "https://github.com/sillcms/sill"
DOCS = REPO + "/tree/main/docs"
ROADMAP = REPO + "/issues?q=is%3Aissue+is%3Aopen+label%3Aepic"
CONTRIBUTING = REPO + "/blob/main/CONTRIBUTING.md"
SECURITY = REPO + "/security"
INSTALL = "docker compose --profile app up -d --build"

if not (API and EMAIL and PASSWORD):
    sys.exit("set SILL_API, SILL_EMAIL and SILL_PASSWORD (see the docstring)")

cookie = ""


def call(method, path, body=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + "/api/v1/admin" + path, data=data, method=method)
    req.add_header("x-cms-csrf", "1")
    if data is not None:
        req.add_header("content-type", "application/json")
    if cookie:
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

def block(text, style="normal"):
    return {"_type": "block", "style": style, "children": [{"_type": "span", "text": text, "marks": []}], "markDefs": []}


def bullet(text):
    b = block(text)
    b.update({"listItem": "bullet", "level": 1})
    return b


def column(title, text, items=None):
    blocks = [block(title, "h3"), block(text)]
    return {"blocks": blocks + [bullet(i) for i in (items or [])]}


def hero(heading, sub, buttons, alignment="left"):
    return {"_type": "sectionHero", "heading": heading, "subheading": sub, "alignment": alignment,
            "buttons": [{"text": t, "href": h} for t, h in buttons]}


def cards(heading, items, anchor=None, background=None):
    s = {"_type": "sectionCards", "cards": [dict(zip(("title", "text", "href"), c)) for c in items]}
    if heading:
        s["heading"] = heading
    settings = {}
    if anchor:
        settings["anchorId"] = anchor
    if background:
        settings["background"] = background
    if settings:
        s["settings"] = settings
    for c in s["cards"]:
        if c.get("href") is None:
            c.pop("href", None)
    return s


def cta(heading, text, label, href, style="default"):
    return {"_type": "sectionCta", "heading": heading, "text": text, "button": {"text": label, "href": href}, "style": style}


def install(heading, intro):
    return {"_type": "sectionInstall", "heading": heading, "intro": intro,
            "commands": [{"label": "Run it locally", "command": INSTALL}]}


def comparison(heading, intro, columns, rows, highlight, anchor=None):
    def cell(v):
        return {"value": v} if v in ("yes", "no", "partial") else {"value": "text", "text": v}
    s = {"_type": "sectionComparison", "heading": heading, "intro": intro,
         "columns": [{"heading": c, "highlighted": c == highlight} for c in columns],
         "rows": [{"label": r[0], "cells": [cell(v) for v in r[1:]]} for r in rows]}
    if anchor:
        s["settings"] = {"anchorId": anchor}
    return s


def faq(heading, items, anchor=None):
    s = {"_type": "sectionFaq", "heading": heading,
         "items": [{"question": q, "answer": [block(a)]} for q, a in items]}
    if anchor:
        s["settings"] = {"anchorId": anchor}
    return s


# --- Pages -------------------------------------------------------------------

def home():
    return [
        hero("Publish without rebuilding.",
             "An open-source CMS for the whole site, front end included, where a publish refreshes only the pages it touched. Sill is in early access.",
             [("Read the docs", DOCS), ("Star on GitHub", REPO)]),
        cards("Ready for AI, with people still deciding.", [
            ("Agents write drafts, editors decide",
             "Connect any MCP client. Sill's MCP server has 20 content tools, each with the same roles and checks as the admin, and an agent's draft waits for an editor's approval before it goes live.",
             "/features/#g-dev"),
            ("Ready for AI search",
             "Markdown copies, llms.txt and JSON-LD built in. You decide which AI crawlers get in.", "/features/#g-seo"),
            ("Coming soon: AI help for editors",
             "Writing help inside the entry editor, for the people who want it.", ROADMAP),
        ]),
        {"_type": "sectionColumns", "settings": {"background": "muted"}, "columns": [
            column("The site and the CMS, in one stack you own.",
                   "Headless platforms hand you an API and leave preview, rebuilds and the front end to you. Plugin-based CMSs put third-party code between your visitors and your database. Sill keeps the editing your team already knows, and ships the site itself."),
            column("No paid tier for teams.",
                   "Roles and review, releases, multilingual, single sign-on and passkeys are all in the free, MIT-licensed core."),
        ]},
        cards("Why Sill", [
            ("No rebuilds on publish",
             "In live mode every page carries cache tags. A publish purges only the tags it touched; every other page stays cached."),
            ("A small attack surface",
             "No plugin code runs between visitors and the database. The renderer and admin API stay private."),
            ("Built for agents",
             "An MCP server gives agents the content tools, under the same roles and checks as the admin."),
        ], background="dark"),
        cards("One front door. Everything else stays private.", [
            ("Go front door", "Public. Serves GET and HEAD only, with the page cache, redirects and media."),
            ("Astro renderer", "Private. Renders a page on a cache miss, with a read-only token."),
            ("Go API", "Private. The admin, the public JSON and the MCP server."),
            ("PostgreSQL", "Private. Content and background jobs."),
        ]),
        cards("Built for the people who write.", [
            ("Nothing skips review", "Drafts from people and agents wait for an editor before they go live."),
            ("See what changed", "Changed words are marked inline, and comments stay pinned to the text."),
            ("Publish on your schedule", "Schedule a post or a change to a live page, and restore any revision."),
        ]),
        cards("Every language is a first-class site.", [
            ("Translations in the core", "Not in a plugin. Editors see which translations have fallen behind their source."),
            ("A language per URL", "Visitors get the right language from the URL, with hreflang links on every page."),
            ("Per language, everywhere", "Sitemaps, RSS, search and menus per language, with translatable alt text and captions."),
        ]),
        cards("One setting between a live site and plain files.", [
            ("Live, from the cache",
             "The default. The Go front door answers from its page cache and asks the Astro renderer only on a miss, so a publish clears just the pages it touched. Editors get draft previews.",
             "/live-or-static/"),
            ("Fully static, built for you",
             "Sill runs the Astro build after each publish and serves plain files. A failed build leaves the last good site up, and the export can go to any file host.",
             "/live-or-static/"),
        ]),
        cards("Bring the site with you.", [
            ("Content", "Posts, pages, authors, categories, tags and navigation menus from a WXR export file, converted to Portable Text."),
            ("A scan first", "Before anything is written, a scan counts what will move, flags markup it cannot convert, and lists the links that will need redirects."),
            ("People", "Users come over with their passwords and keep the roles they know."),
            ("Compare before you move", "What changes when you move, side by side.", "/sill-vs-wordpress/"),
        ]),
        install("Run Sill on your own machine.",
                "All you need is Go 1.26, Bun and Docker. Sill is in early access, so the API can still change, and the upgrade notes list every breaking change."),
        cta("Sill is in early access.",
            "MIT licensed and free, with no paid plan. Read the docs to get started, or star the repository to follow along.",
            "Star on GitHub", REPO, "accent"),
    ]


def features():
    return [
        hero("What a site needs, with nothing in the way.",
             "Every card here is built and tested. What is still on the way is in Coming next. Sill is in early access.",
             [("Read the docs", DOCS), ("See the roadmap", ROADMAP)]),
        cards("Writing and editing", [
            ("Block editor", "Text, images, video, galleries, tables, buttons and code, stored as Portable Text."),
            ("Drafts that save themselves", "Every change is autosaved as a draft. Nothing goes live until you publish."),
            ("Releases and scheduling", "Group entries into a release, schedule it, or schedule a change to a live page."),
            ("Revisions with restore", "See who changed what, and bring back any earlier version."),
            ("Editorial board", "Draft, in review, approved: a review gate before anything goes live."),
            ("Review screen", "Changed words marked inline, with comment threads anchored to the text."),
        ], anchor="g-write"),
        cards(None, [
            ("Translations", "A language per URL, with flags when a translation falls behind."),
            ("Menus", "Nested menus per language. Drag to reorder."),
            ("Media library", "Focal points, replace in place, translatable alt text, metadata stripped."),
            ("Page builder", "Build a page from hero, columns, cards, call to action, FAQ, quote and logo sections. Drag them, hide them, undo a delete."),
            ("Live preview", "See the unsaved draft in your theme beside the fields, at desktop, tablet or phone width, as you type."),
            ("Globals", "Site-wide fields such as the footer text or a phone number, one value per language, inserted into any page."),
        ]),
        cards(None, [
            ("Saved views", "Save the entries list's filters, sort and columns as a named view. Share it with the team or open with it."),
            ("Focus mode", "Hide the menus and panels and write with only the title and body. Your choice is remembered."),
        ]),
        cards("SEO and AI search", [
            ("SEO checks as you type", "The editor's SEO tab lists what to fix before you publish."),
            ("Site check", "Every published page with something to fix, one click from its editor."),
            ("Previews", "See a page as a search result and a social card, and read what agents get."),
            ("Readiness score", "Run about fifteen checks against your live site and see what agents find, with how to fix each."),
            ("Signed bots", "See which AI agents signed their requests in the last 30 days, how often, and what they got back."),
            ("llms.txt and Markdown copies", "AI search can read and cite every page, in every language."),
        ], anchor="g-seo", background="muted"),
        cards(None, [
            ("AI usage policy", "Allow search and AI answers, refuse training. Site-wide or per page."),
            ("Redirects and 404 log", "301s when a URL changes, patterns, and fixes suggested from real 404s."),
        ], background="muted"),
        cards("Publishing and delivery", [
            ("Live or static", "Serve from the page cache, or build plain files on every publish. Switch in settings.", "/live-or-static/"),
            ("Deploy history", "Who changed what, how long it took, and a failed build that never breaks the site."),
            ("Analytics on Home", "Connect your analytics and see visits and top pages where you start your day."),
        ], anchor="g-deliver"),
        cards("Users and security", [
            ("Roles", "Administrator, editor, author and contributor. The admin shows only what each may do."),
            ("Passkeys and single sign-on", "Passkeys, codes with recovery, and any OpenID Connect provider."),
            ("Sessions you can see", "Every signed-in device and its history. Sign one out from the list."),
        ], anchor="g-users", background="muted"),
        cards("Developers and agents", [
            ("MCP server", "20 content tools, OpenAPI, an API catalog and OAuth 2.1 for agents."),
            ("The sill CLI", "Export and import entries as JSON Lines, and bootstrap users."),
            ("Astro themes", "Starter and business themes, with per-page templates such as page-about.astro."),
        ], anchor="g-dev"),
        comparison("How Sill differs",
                   "Headless CMSs give you content and an API, and you build the site. Plugin-based CMSs give you a site, with plugins in the request path. Sill gives you the site, without either trade.",
                   ["Static site generator", "Headless CMS", "Plugin-based CMS", "Sill"], [
                       ("The website", "You build it", "You build and host it, on their API", "Themes", "Astro themes, rendered and cached for you"),
                       ("When one page changes", "Rebuilds pages", "A webhook starts a rebuild in your front end", "Leans on caching plugins", "Purges only the tags that changed, or rebuilds for you"),
                       ("Between visitor and database", "Static files", "Your front end and the vendor's API", "Plugin code on each request", "A GET-only front door, with its cache or plain files"),
                       ("Content is stored as", "Files in a repository", "Structured JSON", "Serialized HTML", "Portable Text JSON"),
                       ("Translations", "Varies by tool", "Locales per field or entry", "Usually a plugin", "In the core, with a language per URL"),
                       ("Hosting", "Any static host", "Their cloud; some can self-host", "Your server or a managed host", "Your server, or static files on any host"),
                   ], "Sill", anchor="f-compare"),
        cards("Coming next", [
            ("Forms", "Forms with a submissions list, email and webhooks."),
            ("Custom content types", "A schema builder for custom content types, and custom taxonomies."),
            ("Plugins", "Plugins with typed hooks; embeds and an audit log."),
            ("Access", "Custom roles and SAML sign-on."),
            ("Comments", "Comments with moderation, to WCAG 2.2 AA."),
            ("Translation workflows", "Connections to translation services, and agent-assisted translation."),
        ], anchor="f-next"),
        cta("Planned work lives in the open.", "Sill is in early access. The larger pieces still to come are epics on GitHub.",
            "See the roadmap", ROADMAP, "accent"),
    ]


def live_or_static():
    return [
        hero("Live or static. Pick one now, switch whenever you like.",
             "Sill can serve your site live from its own page cache, or build it to plain files after every publish. Both modes use the same Astro templates, and moving between them is one setting in the admin.",
             [("Static mode in the docs", DOCS)]),
        {"_type": "sectionColumns", "settings": {"anchorId": "los-modes"}, "columns": [
            column("Live, from the cache", "The default. A publish refreshes only what it touched.", [
                "The Go front door answers from its page cache and asks the Astro renderer only on a miss",
                "Every page carries cache tags, and a publish purges only the tags it touched",
                "Editors get draft previews",
                "Cached pages keep serving if the renderer is down",
                "A shared cache when you run more than one API instance",
            ]),
            column("Fully static, built for you", "Plain files, rebuilt by Sill after every publish.", [
                "Sill runs the Astro build after each publish and serves plain files",
                "A failed build leaves the last good site live; the newest three builds are kept",
                "Ship the export to any file host or CDN",
                "Every publish rebuilds the whole site",
                "Draft previews need live mode",
            ]),
        ]},
        {"_type": "sectionColumns", "settings": {"background": "muted"}, "columns": [
            column("Pick live when", "Each change goes up without a rebuild.", [
                "you publish often and want each change up without a rebuild",
                "editors want to preview drafts on the real site",
                "the site is large, so rebuilding all of it on every publish would be slow",
            ]),
            column("Pick static when", "You want plain files you can put anywhere.", [
                "you want plain files you can put on any file host or CDN",
                "the site changes now and then, so a full rebuild per publish is fine",
                "your editors can do without draft previews",
            ]),
        ]},
        comparison("Same content, two ways to serve it", "Both modes use the same Astro templates and the same content.",
                   ["Live", "Static"], [
                       ("What visitors get", "Pages from the front door's cache", "Plain files that Sill built"),
                       ("When you publish", "Only the pages it touched are purged", "The whole site rebuilds"),
                       ("When something fails", "Cached pages keep serving if the renderer is down", "A failed build leaves the last good site live"),
                       ("Draft previews", "yes", "Need live mode"),
                       ("Where it is served", "Sill's Go front door, on your server", "Sill, or any file host"),
                   ], None, anchor="los-compare"),
        cards("Not sure yet? Start live and change your mind later.", [
            ("Open the admin settings", "Pick Live or Static. That is the whole switch."),
            ("Moving to static never takes the site down", "The site keeps rendering live until its first build is ready, then serves the plain files."),
            ("Going back to live is the same setting", "Pages are served from the cache again, and draft previews come back."),
        ], anchor="los-switch"),
        cta("Sill is in early access.", "Read the docs to try both modes on your own machine.", "Read the docs", DOCS, "accent"),
    ]


def vs_wordpress():
    return [
        hero("Sill and WordPress, side by side.",
             "Sill keeps what WordPress got right: roles, drafts, revisions, menus and templates. Here is what changes when you move, and when WordPress may still be the better fit for you.",
             [("Read the docs", DOCS), ("Star on GitHub", REPO)]),
        cards("What changes", [
            ("No plugin code between visitors and your database",
             "WordPress runs its PHP plugins on each request. In Sill, visitors reach a Go front door that serves only GET and HEAD, from its page cache or from plain files. The renderer and the admin API are not reachable from the internet."),
            ("Templates in Astro, with names you know",
             "WordPress themes are written in PHP. Sill themes are Astro, with WordPress-style templates such as page-about.astro."),
            ("The importer brings your site with you",
             "Posts, pages, authors, categories, tags, media and menus come over from a WordPress export. Old permalinks answer with a 301 to the new address, and a scan shows what will move before anything is written."),
            ("Blocks become structured content",
             "Gutenberg blocks are converted to Portable Text, structured JSON that becomes HTML only when a page renders. The same content can feed a web page, an email or another API."),
        ], anchor="wp-changes"),
        comparison("The short version", "Side by side, topic by topic.", ["WordPress", "Sill"], [
            ("Between visitors and the database", "PHP and plugin code on each request", "A GET-only front door, with its cache or plain files"),
            ("Themes", "PHP themes", "Astro templates, with WordPress-style names"),
            ("Content is stored as", "Serialized HTML", "Portable Text JSON"),
            ("Translations, single sign-on, SEO", "Often a plugin for each", "In the core"),
            ("Extending it", "A large plugin directory and themes marketplace", "A few themes so far; you change Go and Astro code"),
            ("Where it runs", "Your server or a managed host", "Your server, or static files on any host"),
            ("Stage", "Mature, with a long track record", "Early access: the API can still change"),
        ], "Sill", anchor="wp-compare"),
        faq("When WordPress may still be the better fit", [
            ("Your site leans on specific plugins?", "WordPress has a large plugin ecosystem. If a plugin you depend on has no match in Sill, moving means rebuilding that part."),
            ("You want to buy a ready-made theme?", "WordPress has a themes marketplace. Sill has a few themes, and a new design means Astro work."),
            ("You want someone else to host it?", "There is no hosted Sill service. You run it on your own server, or ship static files to a file host."),
            ("You need a long track record today?", "Sill is in early access, and the upgrade notes list every breaking change. If one of these describes you, staying on WordPress for now is a sound choice."),
        ], anchor="wp-fit"),
        cta("Try it on your own machine.", "Sill is in early access. Read the quick start, or star the repository to follow along.",
            "Read the docs", DOCS, "accent"),
    ]


PAGES = [
    ("home", "Sill: publish without rebuilding", home,
     "Sill: an open-source CMS for the whole site",
     "Sill is an open-source CMS in Go and Astro, front end included, where a publish refreshes only the pages it touched. In early access, MIT licensed."),
    ("features", "Features", features,
     "Features: what Sill does today",
     "Editing, SEO and AI search, live or static publishing, roles and sign-in, and an MCP server for agents, all in Sill's free core."),
    ("live-or-static", "Live or static", live_or_static,
     "Live or static: two ways Sill serves a site",
     "Serve your site live from Sill's page cache, or build plain files after every publish. One setting switches between them."),
    ("sill-vs-wordpress", "Sill and WordPress", vs_wordpress,
     "Sill and WordPress, side by side",
     "What changes when you move from WordPress to Sill, a side-by-side table, and when WordPress may still be the better fit."),
]


def find_page(slug):
    found, _ = call("GET", f"/entries?type=page&lang={LANG}&q={slug}")
    for item in found.get("data", []):
        if item.get("slug") == slug:
            return item
    return None


def upsert_page(slug, title, body, seo_title, seo_desc):
    page = find_page(slug)
    if not page:
        created, _ = call("POST", "/entries", {"type": "page", "lang": LANG, "slug": slug, "title": title, "body": body})
        page = created.get("data", created)
    current, headers = call("GET", f"/entries/{page['id']}")
    current = current.get("data", current)
    seo = dict(current.get("seo") or {})
    seo.update({"title": seo_title, "description": seo_desc})
    update = {"type": "page", "lang": LANG, "slug": slug, "title": title, "body": body, "seo": seo, "excerpt": seo_desc}
    _, headers = call("PUT", f"/entries/{page['id']}", update, {"If-Match": headers.get("ETag")})
    if current.get("status") == "published":
        call("POST", f"/entries/{page['id']}/draft/publish", {}, {"If-Match": headers.get("ETag")})
    else:
        call("POST", f"/entries/{page['id']}/status", {"status": "published"})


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
    sign_in()
    for slug, title, body, seo_title, seo_desc in PAGES:
        upsert_page(slug, title, body(), seo_title, seo_desc)
    call("PUT", f"/menus/main/{LANG}", {"name": "Main", "items": [
        url("Features", "/features/"), url("Live or static", "/live-or-static/"), url("Docs", DOCS), url("GitHub", REPO),
    ]})
    call("PUT", f"/menus/footer/{LANG}", {"name": "Footer", "items": [
        heading("Product", [url("Home", "/"), url("Features", "/features/"), url("Live or static", "/live-or-static/"),
                            url("Sill and WordPress", "/sill-vs-wordpress/"), url("Roadmap", ROADMAP)]),
        heading("Docs", [url("Docs", DOCS), url("Connect agents over MCP", DOCS)]),
        heading("Project", [url("GitHub", REPO), url("Contributing", CONTRIBUTING), url("Security policy", SECURITY)]),
    ]})
    globals_list, _ = call("GET", "/globals")
    items = globals_list.get("data", [])
    set_global(items, "footer_text", "An open-source CMS in Go and Astro. MIT licensed. In early access.")
    set_global(items, "social_links", [{"label": "GitHub", "href": REPO}])
    print("built " + ", ".join(p[0] for p in PAGES) + ", the main and footer menus and the footer globals")


main()
