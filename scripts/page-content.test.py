#!/usr/bin/env python3
"""Check the marketing pages' factual wording against content/entries.jsonl."""
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
entries = [json.loads(line) for line in (root / "content" / "entries.jsonl").read_text().splitlines() if line.strip()]
by_slug = {entry["slug"]: entry for entry in entries}
failures = []


def check(name, condition, detail):
    if not condition:
        failures.append(f"{name}: {detail}")


def strings(node):
    if isinstance(node, str):
        yield node
    elif isinstance(node, list):
        for item in node:
            yield from strings(item)
    elif isinstance(node, dict):
        for item in node.values():
            yield from strings(item)


def card(entry, title):
    for block in entry["body"]:
        for item in block.get("cards", []) if isinstance(block, dict) else []:
            if item.get("title") == title:
                return item
    failures.append(f"{entry['slug']}: no card titled {title}")
    return {}


def comparison_row(entry, label):
    for block in entry["body"]:
        if isinstance(block, dict) and block.get("_type") == "sectionComparison":
            for row in block.get("rows", []):
                if row.get("label") == label:
                    return row
    failures.append(f"{entry['slug']}: no comparison row {label}")
    return {"cells": [{} for _ in range(4)]}


home = by_slug["home"]
features = by_slug["features"]
wordpress = by_slug["sill-vs-wordpress"]
live_or_static = by_slug["live-or-static"]
all_text = list(strings(entries))

joined = "\n".join(all_text)
check("methods", not re.search(r"\bGET[- ]only\b", joined, re.I), "a page still says GET-only")
for entry in (features, wordpress):
    row = comparison_row(entry, "Between visitor" + ("s and the database" if entry is wordpress else " and database"))
    sill_cell = row["cells"][-1].get("text", "")
    check("methods", "GET and HEAD only" in sill_cell, f"{entry['slug']} comparison says {sill_cell!r}")
visitor = card(home, "Visitor").get("text", "")
check("methods", visitor == "GET and HEAD only", f"home architecture card says {visitor!r}")

subheading = features["body"][0].get("subheading", "")
check("coming next", "available today" in subheading and "except those marked Coming next" in subheading,
      f"features opening says {subheading!r}")
check("coming next", "built and tested" not in subheading, "features opening still makes a blanket tested claim")

review_texts = [
    card(home, "Editorial review").get("text", ""),
    card(features, "Editorial board").get("text", ""),
]
check("editorial review", all("can require approval" in text for text in review_texts), f"review cards say {review_texts!r}")
check("editorial review", not any(phrase in joined for phrase in ("Nothing skips review", "before anything goes live", "waits for an editor's approval")),
      "an unconditional review claim remains")

preview = card(features, "Live preview").get("text", "")
for phrase in ("unsaved fields", "memory", "Separate preview links", "live mode"):
    check("preview", phrase in preview, f"live-preview card missing {phrase!r}: {preview!r}")
check("preview", any(text == "Draft previews need live mode" for text in strings(live_or_static)),
      "live-or-static no longer states the mode restriction")

ai = card(features, "llms.txt and Markdown copies").get("text", "")
for phrase in ("can generate Markdown copies and indexes", "live and static modes", "crawlers may read", "external search engine decides whether it cites"):
    check("AI access", phrase in ai, f"AI card missing {phrase!r}: {ai!r}")
check("AI access", "can read and cite every page" not in ai, "AI card still promises citation")
home_ai = card(home, "Ready for AI search").get("text", "")
check("AI access", "Markdown copies" in home_ai and "crawlers" in home_ai, f"home AI card says {home_ai!r}")
policy = card(features, "AI usage policy").get("text", "")
check("AI access", "Site-wide or per page" in policy, f"AI policy card says {policy!r}")

visual_cards = []
for block in features["body"]:
    if isinstance(block, dict):
        visual_cards.extend(item for item in block.get("cards", []) if "type into marked text" in item.get("text", ""))
check("visual editing", len(visual_cards) == 1, f"{len(visual_cards)} cards mention typing on the page")
if visual_cards:
    visual = visual_cards[0].get("text", "")
    for phrase in ("Visual", "column text", "FAQ answers", "600 px", "form"):
        check("visual editing", phrase in visual, f"visual-editing card missing {phrase!r}: {visual!r}")

intro = features["body"][9].get("intro", "")
check("plugin qualification", "able to run in the application request path" in intro, f"features comparison intro says {intro!r}")
generic = comparison_row(features, "Between visitor and database")["cells"][2].get("text", "")
check("plugin qualification", "when the application handles the request" in generic and "on each request" not in generic,
      f"generic comparison cell says {generic!r}")
wp_card = card(wordpress, "No plugin code between visitors and your database").get("text", "")
check("plugin qualification", "When WordPress itself answers a page request" in wp_card and "on each request" not in wp_card,
      f"WordPress card says {wp_card!r}")
wp_cell = comparison_row(wordpress, "Between visitors and the database")["cells"][0].get("text", "")
check("plugin qualification", "when WordPress handles the request" in wp_cell and "on each request" not in wp_cell,
      f"WordPress comparison cell says {wp_cell!r}")

home_why = next((text for text in strings(home) if "Plugin-based CMSs" in text), "")
check("plugin qualification", "Plugin-based CMSs put third-party code between your visitors and your database when the application handles the request." in home_why,
      f"home comparison says {home_why!r}")



def section(entry, anchor):
    for block in entry["body"]:
        if block.get("settings", {}).get("anchorId") == anchor:
            return block
    failures.append(f"{entry['slug']}: no section with the anchor {anchor}")
    return {}


for entry, anchors in (
    (home, ("ai", "editors", "languages", "live-or-static", "wordpress")),
    (features, ("g-write", "g-seo", "g-deliver", "g-users", "g-dev", "f-next")),
    (live_or_static, ("los-switch",)),
    (wordpress, ("wp-fit",)),
):
    for anchor in anchors:
        check("intros", section(entry, anchor).get("intro", "").strip(), f"{entry['slug']} section {anchor} has no intro")
for title in ("Agents use the admin's roles", "Ready for AI search", "AI help for editors", "Live, from the cache.", "Fully static, built for you."):
    check("link labels", card(home, title).get("linkLabel"), f"home card {title!r} has no link label")
planned = [card(home, "AI help for editors"), card(home, "WPML and Rank Math importers"), *section(features, "f-next").get("cards", [])]
check("coming soon", "taxonomies" in card(features, "Custom content types").get("text", "") and
      not any("taxonom" in text.lower() for text in strings(section(features, "f-next"))), "custom taxonomies are available, not planned")
check("coming soon", all(item.get("badge") == "Coming soon" for item in planned), "a planned feature is not marked Coming soon")
check("coming soon", not any(text.startswith("Coming soon:") for text in all_text), "a title still carries the words Coming soon instead of a badge")
items = [block for column in section(live_or_static, "los-modes").get("columns", []) for block in column["blocks"] if block.get("listItem")]
caveats = ["".join(span["text"] for span in block["children"]) for block in items if block.get("itemKind") == "caveat"]
check("drawbacks", caveats == ["Every publish rebuilds the whole site", "Draft previews need live mode"], f"the caveats are {caveats!r}")

if failures:
    for failure in failures:
        print("FAIL", failure)
    sys.exit(1)
print("page-content wording: all passed")
