#!/usr/bin/env bash
# Tests for scripts/content-check: it passes on the committed export and fails on
# a copy with one bad entry added. Each case copies content/ to a temporary
# folder, appends one entry and rewrites manifest.json to match, so the only
# problem left is the one under test.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
check="$here/scripts/content-check"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fails=0

# Run python with -I so nothing in the work folder is imported.
add_entry() { # <dir> <python expression that edits the dict e>
  python3 -I - "$1" "$2" <<'EOF'
import hashlib, json, os, sys
d, edit = sys.argv[1], sys.argv[2]
with open(os.path.join(d, "entries.jsonl")) as f:
    e = json.loads(f.readline())
e.update({"id": "00000000-0000-0000-0000-000000000001", "slug": "test-entry", "title": "Test entry"})
exec(edit)
with open(os.path.join(d, "entries.jsonl"), "a") as f:
    f.write(json.dumps(e) + "\n")
m = json.load(open(os.path.join(d, "manifest.json")))
for rec in m["files"]:
    data = open(os.path.join(d, rec["path"]), "rb").read()
    rec["size"], rec["sha256"] = len(data), hashlib.sha256(data).hexdigest()
json.dump(m, open(os.path.join(d, "manifest.json"), "w"), indent=2)
EOF
}

expect() { # <name> <want exit> <want text or ""> <dir>
  local out code
  out="$("$check" "$4" 2>&1)" && code=0 || code=$?
  if [[ "$code" != "$2" ]] || [[ -n "$3" && "$out" != *"$3"* ]]; then
    echo "FAIL $1: exit $code, output:"; echo "$out"; fails=$((fails + 1))
  else
    echo "ok   $1 (exit $code)"
  fi
}

case_dir() { rm -rf "$work/$1"; cp -R "$here/content" "$work/$1"; echo "$work/$1"; }

expect "committed export passes" 0 "content-check: ok" "$here/content"

d="$(case_dir home)"
add_entry "$d" 'e["body"] = [{"_type": "block", "style": "normal", "markDefs": [], "children": [{"_type": "span", "text": "See /Users/someone/site/notes.md", "marks": []}]}]'
expect "home-directory path fails" 1 "local path '/Users/someone'" "$d"

d="$(case_dir linux-home)"
add_entry "$d" 'e["seo"] = {"title": "x", "description": "copied from /home/someone/drafts"}'
expect "home-directory path in SEO fails" 1 "local path '/home/someone'" "$d"

d="$(case_dir draft)"
add_entry "$d" 'e["status"] = "draft"'
expect "draft entry fails" 1 "status is 'draft', not published" "$d"

d="$(case_dir email)"
add_entry "$d" 'e["title"] = "Write to someone@example.org"'
expect "email address fails" 1 "email address" "$d"

d="$(case_dir name)"
add_entry "$d" 'e["title"] = "Notes by Testperson Example"'
CONTENT_CHECK_NAMES="Testperson Example" expect "listed personal name fails" 1 "personal name" "$d"

d="$(case_dir quote)"
add_entry "$d" 'e["body"] = [{"_type": "sectionQuote", "quote": "Nice.", "name": "A Person"}]'
expect "named quote fails" 1 "quotes a named person" "$d"

d="$(case_dir alt)"
add_entry "$d" 'e["body"] = [{"_type": "sectionHero", "heading": "x", "image": {"src": "/media/a.png", "alt": ""}}]'
expect "image without alt fails" 1 "image without alt text" "$d"

d="$(case_dir manifest)"
echo "" >>"$d/entries.jsonl"
expect "file changed after export fails" 1 "differs from its size or SHA-256" "$d"

if (( fails )); then echo "$fails failed"; exit 1; fi
echo "all passed"
