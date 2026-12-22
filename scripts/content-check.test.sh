#!/usr/bin/env bash
# Tests for scripts/content-check: it passes on the committed export and fails on
# a copy changed in exactly one way. Each case copies content/ to a temporary
# folder, applies one python edit, and then rebuilds manifest.json from the folder
# (entry count, sizes, hashes, file list) so the manifest stays consistent; the
# manifest cases are the only ones that break it, and they break one thing each.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
check="$here/scripts/content-check"
work="$(mktemp -d)"
names_tmp=""
cleanup() { rm -rf "$work"; [[ -z "$names_tmp" ]] || rm -f "$names_tmp"; }
trap cleanup EXIT
fails=0

# edit <dir> <python statements> [no-manifest]
# The statements run with d (the folder) and helpers path(), new_entry(),
# write(), manifest(), save(); python runs with -I so nothing in the work
# folder is imported.
edit() {
  python3 -I - "$1" "$2" "${3:-}" <<'EOF'
import hashlib, json, os, sys
d, code, keep_manifest = sys.argv[1], sys.argv[2], sys.argv[3] == "no-manifest"
def path(n): return os.path.join(d, n)
def new_entry(**kw):
    with open(path("entries.jsonl")) as f:
        e = json.loads(f.readline())
    e.update({"id": "00000000-0000-0000-0000-000000000001", "slug": "test-entry", "title": "Test entry"})
    e.update(kw)
    with open(path("entries.jsonl"), "a") as f:
        f.write(json.dumps(e) + "\n")
def write(name, data):
    os.makedirs(os.path.dirname(path(name)), exist_ok=True)
    with open(path(name), "wb") as f:
        f.write(data)
def manifest():
    with open(path("manifest.json")) as f:
        return json.load(f)
def save(m):
    with open(path("manifest.json"), "w") as f:
        json.dump(m, f, indent=2)
exec(code)
if not keep_manifest:
    m = manifest()
    with open(path("entries.jsonl")) as f:
        m["entries"] = sum(1 for l in f if l.strip())
    files = ["entries.jsonl", "media.jsonl"]
    for root, _, names in os.walk(path("media")):
        for n in names:
            files.append(os.path.relpath(os.path.join(root, n), d))
    old = {r["path"]: r for r in m["files"]}
    m["files"] = []
    for p in files:
        data = open(path(p), "rb").read()
        rec = {"path": p, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
        if "media_id" in old.get(p, {}):
            rec["media_id"] = old[p]["media_id"]
        m["files"].append(rec)
    save(m)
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
jstr() { python3 -I -c 'import json,sys;print(json.dumps(sys.argv[1]))' "$1"; }
text_body() { printf '[{"_type": "block", "style": "normal", "markDefs": [], "children": [{"_type": "span", "text": %s, "marks": []}]}]' "$(jstr "$1")"; }
img() { printf '{"src": "/media/a.png", "alt": %s, "width": 10, "height": 10}' "$(jstr "$1")"; }

expect "committed export passes" 0 "content-check: ok" "$here/content"

d="$(case_dir clean-added)"; edit "$d" 'new_entry()'
expect "an added clean entry passes (fixture is consistent)" 0 "content-check: ok" "$d"

# --- paths, on decoded values
d="$(case_dir home)"; edit "$d" "new_entry(body=json.loads('''$(text_body 'See /Users/someone/site/notes.md')'''))"
expect "home-directory path fails" 1 "local path '/Users" "$d"
d="$(case_dir escaped)"; edit "$d" 'new_entry(title="x"); s=open(path("entries.jsonl")).read().replace("\"x\"", "\"\\u002fUsers\\u002fsomeone\\u002fa\""); open(path("entries.jsonl"),"w").write(s)'
expect "path written with JSON escapes fails" 1 "local path" "$d"
d="$(case_dir linux-home)"; edit "$d" 'new_entry(seo={"title": "x", "description": "copied from /home/someone/drafts"})'
expect "home-directory path in SEO fails" 1 "local path '/home" "$d"
d="$(case_dir windows)"; edit "$d" 'new_entry(title="C:\\Work\\notes.txt")'
expect "Windows path fails" 1 "local path" "$d"
d="$(case_dir tilde)"; edit "$d" 'new_entry(excerpt="see ~/notes")'
expect "tilde path fails" 1 "local path" "$d"
d="$(case_dir etc)"; edit "$d" 'new_entry(excerpt="see /etc/hosts")'
expect "system path fails" 1 "local path" "$d"
d="$(case_dir keypath)"; edit "$d" 'new_entry(seo={"/Users/x/k": "v"})'
expect "path in a JSON key fails" 1 "local path" "$d"
d="$(case_dir mediapath)"; edit "$d" 'write("media.jsonl", json.dumps({"id":"00000000-0000-0000-0000-0000000000aa","filename":"/tmp/a.png","mime":"text/plain","alt":""}).encode()+b"\n"); write("media/ab/a.png", b"png")'
expect "path in a media record fails" 1 "media.jsonl:1 (/tmp/a.png)" "$d"
d="$(case_dir plain-text)"; edit "$d" 'write("README.md", open(path("README.md"),"rb").read()+b"\nat /home/someone/x\n")' no-manifest
expect "path in README.md fails" 1 "README.md:" "$d"
d="$(case_dir site-path)"; edit "$d" 'new_entry(excerpt="See /features/ and https://example.org/home/page and the live-or-static page")'
expect "site paths and URLs are not local paths" 0 "content-check: ok" "$d"

# --- other content rules
d="$(case_dir draft)"; edit "$d" 'new_entry(status="draft")'
expect "draft entry fails" 1 "status is 'draft', not published" "$d"
d="$(case_dir email)"; edit "$d" 'new_entry(title="Write to someone@example.org")'
expect "email address fails" 1 "email address" "$d"
d="$(case_dir quote)"; edit "$d" 'new_entry(body=[{"_type": "sectionQuote", "quote": "Nice.", "name": "A Person"}])'
expect "named quote fails" 1 "quotes a named person" "$d"
d="$(case_dir author)"; edit "$d" 'new_entry(author="Someone Else")'
expect "named author field fails" 1 "author names a person" "$d"
d="$(case_dir opaque-author)"; edit "$d" 'new_entry(author_id="00000000-0000-0000-0000-0000000000aa", user_id="00000000-0000-0000-0000-0000000000bb")'
expect "populated opaque identity fields pass" 0 "content-check: ok" "$d"

# --- personal names: only from a file named by CONTENT_CHECK_NAMES_FILE, outside the repo
printf 'Testperson Example\n' >"$work/names.txt"
d="$(case_dir name)"; edit "$d" 'new_entry(title="Notes by Testperson Example")'
CONTENT_CHECK_NAMES_FILE="$work/names.txt" expect "listed personal name fails" 1 "personal name" "$d"
expect "names file unset: nothing is read from git or the repo, the name is not checked" 0 "content-check: ok" "$d"
out="$(GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=user.name GIT_CONFIG_VALUE_0="Testperson Example" "$check" "$d" 2>&1)" \
  && echo "ok   git user.name is not read" || { echo "FAIL git user.name read: $out"; fails=$((fails + 1)); }
d="$(case_dir name-escaped)"; edit "$d" 'new_entry(title="Notes by Testperson Example"); s=open(path("entries.jsonl")).read().replace("Testperson", "\\u0054estperson"); open(path("entries.jsonl"),"w").write(s)'
CONTENT_CHECK_NAMES_FILE="$work/names.txt" expect "listed name written with JSON escapes fails" 1 "personal name" "$d"
names_tmp="$(mktemp "$here/.names-test.XXXXXX")"
cp "$work/names.txt" "$names_tmp"
out="$(CONTENT_CHECK_NAMES_FILE="$names_tmp" "$check" "$here/content" 2>&1)" && code=0 || code=$?
rm -f "$names_tmp"; names_tmp=""
if [[ "$code" == 2 && "$out" == *"outside the repository"* ]]; then echo "ok   names file inside the repo is refused (exit 2)"
else echo "FAIL names file in repo: $code $out"; fails=$((fails + 1)); fi

# --- images and alt text
d="$(case_dir alt-block)"; edit "$d" "new_entry(body=[json.loads('''$(img '')''') | {'_type': 'image'}])"
expect "image block without alt fails" 1 "body[0] has an image without alt text" "$d"
d="$(case_dir alt-ok)"; edit "$d" "new_entry(body=[json.loads('''$(img 'A chart')''') | {'_type': 'image'}])"
expect "image block with alt passes" 0 "content-check: ok" "$d"
d="$(case_dir alt-decorative)"; edit "$d" "new_entry(body=[json.loads('''$(img '')''') | {'_type': 'image', 'decorative': True}])"
expect "decorative image with empty alt passes" 0 "content-check: ok" "$d"
d="$(case_dir alt-decorative-bad)"; edit "$d" "new_entry(body=[json.loads('''$(img 'x')''') | {'_type': 'image', 'decorative': True}])"
expect "decorative image with alt text fails" 1 "decorative but has alt text" "$d"
d="$(case_dir alt-map)"; edit "$d" "new_entry(body=[json.loads('''$(img '')''') | {'_type': 'image', 'alt': {'en': 'x'}}])"
expect "alt that is a per-language map fails (the entry's own alt is a string)" 1 "without alt text" "$d"
d="$(case_dir alt-hero)"; edit "$d" "new_entry(body=[{'_type': 'sectionHero', 'heading': 'x', 'image': json.loads('''$(img '')''')}])"
expect "hero image without alt fails" 1 "body[0].image has an image without alt" "$d"
d="$(case_dir alt-card)"; edit "$d" "new_entry(body=[{'_type': 'sectionCards', 'cards': [{'title': 'a'}, {'title': 'b', 'image': json.loads('''$(img '')''')}]}])"
expect "card image without alt fails" 1 "body[0].cards[1].image has an image" "$d"
d="$(case_dir alt-photo)"; edit "$d" "new_entry(body=[{'_type': 'sectionQuote', 'quote': 'q', 'photo': json.loads('''$(img '')''')}])"
expect "quote photo without alt fails" 1 "body[0].photo has an image" "$d"
d="$(case_dir alt-logos)"; edit "$d" "new_entry(body=[{'_type': 'sectionLogos', 'logos': [json.loads('''$(img '')''')]}])"
expect "logo without alt fails" 1 "body[0].logos[0] has an image" "$d"
d="$(case_dir alt-gallery)"; edit "$d" "new_entry(body=[{'_type': 'gallery', 'images': [json.loads('''$(img '')''')]}])"
expect "gallery image without alt fails" 1 "body[0].images[0] has an image" "$d"
d="$(case_dir alt-stray)"; edit "$d" "new_entry(body=[{'_type': 'sectionColumns', 'columns': [{'pic': json.loads('''$(img 'x')''')}]}])"
expect "image in an unknown place fails" 1 "a place this check does not know" "$d"
d="$(case_dir alt-media)"; edit "$d" 'write("media.jsonl", json.dumps({"id":"00000000-0000-0000-0000-0000000000aa","filename":"a.png","mime":"image/png","alt":" "}).encode()+b"\n"); write("media/ab/a.png", b"png"); m=manifest(); m["files"]=[]; save(m)'
expect "media record without alt fails" 1 "media.jsonl:1 (a.png): image without alt text" "$d"
d="$(case_dir alt-media-ok)"; edit "$d" 'write("media.jsonl", json.dumps({"id":"00000000-0000-0000-0000-0000000000aa","filename":"a.png","mime":"image/png","alt":"A chart"}).encode()+b"\n"); write("media/ab/a.png", b"png"); m=manifest(); m["files"]=[{"path":"media/ab/a.png","media_id":"00000000-0000-0000-0000-0000000000aa"}]; save(m)'
expect "media record with alt and its file passes" 0 "content-check: ok" "$d"
d="$(case_dir alt-media-lang-ok)"; edit "$d" 'write("media.jsonl", json.dumps({"id":"00000000-0000-0000-0000-0000000000aa","filename":"a.png","mime":"image/png","alt":{"en":"A chart","fr":"Un graphique"}}).encode()+b"\n"); write("media/ab/a.png", b"png"); m=manifest(); m["files"]=[{"path":"media/ab/a.png","media_id":"00000000-0000-0000-0000-0000000000aa"}]; save(m)'
expect "media record with alt in every entry language passes" 0 "content-check: ok" "$d"
d="$(case_dir alt-media-lang)"; edit "$d" 'write("media.jsonl", json.dumps({"id":"00000000-0000-0000-0000-0000000000aa","filename":"a.png","mime":"image/png","alt":{"fr":"Un graphique"}}).encode()+b"\n"); write("media/ab/a.png", b"png"); m=manifest(); m["files"]=[{"path":"media/ab/a.png","media_id":"00000000-0000-0000-0000-0000000000aa"}]; save(m)'
expect "media record missing alt in an entry language fails" 1 "image without alt text in en" "$d"
d="$(case_dir media-dup)"; edit "$d" 'write("media.jsonl", b"".join(json.dumps({"id":"00000000-0000-0000-0000-0000000000aa","filename":n,"mime":"text/plain"}).encode()+b"\n" for n in ("a.txt","b.txt"))); m=manifest(); m["files"]=[]; save(m)'
expect "two media records with one id fail" 1 "duplicate media id" "$d"

media_files='write("media/ab/a.txt", b"x"); m=manifest(); m["files"]=[{"path":"media/ab/a.txt","media_id":"00000000-0000-0000-0000-0000000000aa"}]; save(m)'
d="$(case_dir media-id-missing)"; edit "$d" 'write("media.jsonl", json.dumps({"filename":"a.txt","mime":"text/plain"}).encode()+b"\n"); '"$media_files"
expect "media record with a missing id fails" 1 "unusable media id" "$d"
d="$(case_dir media-id-empty)"; edit "$d" 'write("media.jsonl", json.dumps({"id":"","filename":"a.txt","mime":"text/plain"}).encode()+b"\n"); '"$media_files"
expect "media record with an empty id fails" 1 "unusable media id" "$d"
d="$(case_dir media-id-nonstring)"; edit "$d" 'write("media.jsonl", json.dumps({"id":42,"filename":"a.txt","mime":"text/plain"}).encode()+b"\n"); '"$media_files"
expect "media record with a non-string id fails" 1 "unusable media id" "$d"

# --- manifest: one thing wrong at a time
d="$(case_dir m-changed)"; edit "$d" 'write("entries.jsonl", open(path("entries.jsonl"),"rb").read()+b"\n")' no-manifest
expect "file changed after export fails" 1 "differs from its size or SHA-256" "$d"
d="$(case_dir m-count)"; edit "$d" 'm=manifest(); m["entries"]+=1; save(m)' no-manifest
expect "wrong entry count fails" 1 "entries is 5, entries.jsonl holds 4" "$d"
d="$(case_dir m-unlisted)"; edit "$d" 'write("media/zz/extra.png", b"png")' no-manifest
expect "file in the export but not listed fails" 1 "media/zz/extra.png is in the export but not listed" "$d"
d="$(case_dir m-missing)"; edit "$d" 'm=manifest(); m["files"].append({"path":"media/gone.png","size":1,"sha256":"x"}); save(m)' no-manifest
expect "listed file that is missing fails" 1 "media/gone.png is listed but missing" "$d"
d="$(case_dir m-required)"; edit "$d" 'm=manifest(); m["files"]=[r for r in m["files"] if r["path"]!="media.jsonl"]; save(m)' no-manifest
expect "required file not listed fails" 1 "media.jsonl is not listed" "$d"
d="$(case_dir m-dup)"; edit "$d" 'm=manifest(); m["files"].append(m["files"][0]); save(m)' no-manifest
expect "file listed twice fails" 1 "is listed twice" "$d"
d="$(case_dir m-escape)"; edit "$d" 'm=manifest(); m["files"].append({"path":"../outside","size":0,"sha256":"x"}); save(m)' no-manifest
expect "path outside the folder fails" 1 "unusable path" "$d"
d="$(case_dir m-link)"; edit "$d" 'os.symlink("entries.jsonl", path("media.link"))' no-manifest
expect "linked file fails" 1 "a link" "$d"
d="$(case_dir m-stray)"; edit "$d" 'write("notes.txt", b"hello")' no-manifest
expect "unmanaged file fails" 1 "not a file an export writes" "$d"
d="$(case_dir m-null)"; edit "$d" 'write("manifest.json", b"null\n")' no-manifest
expect "manifest containing only null fails" 1 "no files list" "$d"

# --- round 2: paths by policy, not by a list of folders (item 4)
d="$(case_dir usr-path)"; edit "$d" 'new_entry(excerpt="see /usr/local/share/site.png")'
expect "path under /usr fails" 1 "local path '/usr/local/share/site.png'" "$d"
d="$(case_dir data-path)"; edit "$d" 'new_entry(excerpt="see /data/editor/draft.png")'
expect "path under /data fails" 1 "local path '/data/editor/draft.png'" "$d"
d="$(case_dir other-path)"; edit "$d" 'new_entry(excerpt="copied from /srv2/build/out/page.html")'
expect "any multi-segment path outside the site routes fails" 1 "local path '/srv2/build" "$d"
d="$(case_dir site-routes)"; edit "$d" 'new_entry(excerpt="See /en/features/, /features/#g-dev, /theme/default.css, /media/ab/a.png, /pricing and /test-entry/part")'
expect "site routes (slugs, languages, media, theme, one segment) pass" 0 "content-check: ok" "$d"

# --- round 2: images nested in columns (item 5)
d="$(case_dir col-img-ok)"; edit "$d" "new_entry(body=[{'_type': 'sectionColumns', 'columns': [{'blocks': [json.loads('$(img 'A chart')') | {'_type': 'image'}]}, {'blocks': []}]}])"
expect "image block with alt inside a column passes" 0 "content-check: ok" "$d"
d="$(case_dir col-img-ext)"; edit "$d" "new_entry(body=[{'_type': 'sectionColumns', 'columns': [{'blocks': [{'_type': 'image', 'src': 'https://example.org/a.png'}]}, {'blocks': []}]}])"
expect "external image without alt inside a column fails" 1 "body[0].columns[0].blocks[0] has an image without alt text" "$d"
d="$(case_dir col-gallery)"; edit "$d" "new_entry(body=[{'_type': 'sectionColumns', 'columns': [{'blocks': [{'_type': 'gallery', 'images': [json.loads('$(img '')')]}]}, {'blocks': []}]}])"
expect "gallery image without alt inside a column fails" 1 "body[0].columns[0].blocks[0].images[0] has an image without alt" "$d"

# --- round 2: personal data at any depth (new item B)
d="$(case_dir nested-author)"; edit "$d" 'new_entry(body=[{"_type": "sectionCards", "cards": [{"title": "a", "author_name": "Someone Else"}, {"title": "b"}]}])'
expect "nested author_name fails" 1 "author_name names a person" "$d"
d="$(case_dir seo-author)"; edit "$d" 'new_entry(seo={"title": "x", "author": "Someone Else"})'
expect "author in SEO fails" 1 ".seo.author names a person" "$d"
d="$(case_dir nested-quote)"; edit "$d" 'new_entry(body=[{"_type": "sectionColumns", "columns": [{"blocks": [{"_type": "sectionQuote", "quote": "q", "name": "A Person"}]}, {"blocks": []}]}])'
expect "named quote nested in a column fails" 1 "quotes a named person" "$d"
d="$(case_dir media-uploader)"; edit "$d" 'write("media.jsonl", json.dumps({"id":"00000000-0000-0000-0000-0000000000aa","filename":"a.txt","mime":"text/plain","meta":{"uploaded_by":"Someone Else"}}).encode()+b"\n"); write("media/ab/a.txt", b"x"); m=manifest(); m["files"]=[{"path":"media/ab/a.txt","media_id":"00000000-0000-0000-0000-0000000000aa"}]; save(m)'
expect "nested uploader in a media record fails" 1 "uploaded_by names a person" "$d"

# --- round 2: manifest against the files present (item 6)
printf '{"id":"00000000-0000-0000-0000-0000000000aa","filename":"leak@example.org"}\n' >"$work/outside.jsonl"
d="$(case_dir m-linked-required)"; rm "$d/media.jsonl"; ln -s "$work/outside.jsonl" "$d/media.jsonl"
out="$("$check" "$d" 2>&1)" && code=0 || code=$?
if [[ "$code" == 1 && "$out" == *"media.jsonl: a link"* && "$out" != *"leak@example.org"* ]]; then echo "ok   linked required file is reported and not read (exit 1)"
else echo "FAIL linked required file: $code $out"; fails=$((fails + 1)); fi
media_pair='write("media.jsonl", b"".join(json.dumps({"id":i,"filename":i[-2:]+".txt","mime":"text/plain"}).encode()+b"\n" for i in ("00000000-0000-0000-0000-0000000000aa","00000000-0000-0000-0000-0000000000bb"))); write("media/aa/a.txt", b"a"); write("media/bb/b.txt", b"b")'
d="$(case_dir m-media-ok)"; edit "$d" "$media_pair"'; m=manifest(); m["files"]=[{"path":"media/aa/a.txt","media_id":"00000000-0000-0000-0000-0000000000aa"},{"path":"media/bb/b.txt","media_id":"00000000-0000-0000-0000-0000000000bb"}]; save(m)'
expect "two media files with their media_ids pass" 0 "content-check: ok" "$d"
d="$(case_dir m-media-noid)"; edit "$d" "$media_pair"'; m=manifest(); m["files"]=[{"path":"media/aa/a.txt","media_id":"00000000-0000-0000-0000-0000000000aa"},{"path":"media/bb/b.txt"}]; save(m)'
expect "one media file without media_id still fails" 1 "media/bb/b.txt has no media_id" "$d"
d="$(case_dir m-media-same)"; edit "$d" "$media_pair"'; m=manifest(); m["files"]=[{"path":"media/aa/a.txt","media_id":"00000000-0000-0000-0000-0000000000aa"},{"path":"media/bb/b.txt","media_id":"00000000-0000-0000-0000-0000000000aa"}]; save(m)'
expect "two media files with one media_id fail" 1 "have the same media_id" "$d"

# --- scripts/content-export, against a local stand-in for Sill's export API
# (items 1 and A). Each run uses a copy of the repository, so content/ here is
# never touched.
cat >"$work/fake-sill.py" <<'EOF'
import http.server, json, sys
zip_path, port_file = sys.argv[1], sys.argv[2]
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, body, ctype="application/json", cookie=False):
        self.send_response(200)
        self.send_header("content-type", ctype)
        if cookie:
            self.send_header("set-cookie", "sid=1; Path=/")
        self.end_headers()
        self.wfile.write(body)
    def do_POST(self):
        self.rfile.read(int(self.headers.get("content-length") or 0))
        if self.path.endswith("/session"):
            self.reply(b"{}", cookie=True)
        else:
            self.reply(json.dumps({"data": {"id": "e1", "status": "queued"}}).encode())
    def do_GET(self):
        if self.path.endswith("/download"):
            with open(zip_path, "rb") as f:
                self.reply(f.read(), "application/zip")
        else:
            self.reply(json.dumps({"data": {"id": "e1", "status": "succeeded", "progress": 5}}).encode())
srv = http.server.HTTPServer(("127.0.0.1", 0), H)
with open(port_file, "w") as f:
    f.write(str(srv.server_address[1]))
srv.serve_forever()
EOF
# make_zip <export dir> [extra name ...]: the export's files, a media/ folder entry and the extras
make_zip() {
  python3 -I - "$work/export.zip" "$@" <<'EOF'
import os, sys, zipfile
out, src, extra = sys.argv[1], sys.argv[2], sys.argv[3:]
with zipfile.ZipFile(out, "w") as z:
    for n in ("entries.jsonl", "media.jsonl"):
        z.write(os.path.join(src, n), n)
    z.writestr("media/", b"")
    for n in extra:
        z.writestr(n, b"extra\n")
    z.write(os.path.join(src, "manifest.json"), "manifest.json")
EOF
}
fresh_repo() {
  rm -rf "$work/repo" "$work/before"; mkdir -p "$work/repo/scripts"
  cp "$here/scripts/content-export" "$here/scripts/content-check" "$work/repo/scripts/"
  cp -R "$here/content" "$work/repo/content"
  cp -R "$work/repo/content" "$work/before"
}
same_as_before() { diff -r "$work/before" "$work/repo/content" >/dev/null && ! ls -A "$work/repo" | grep -q '^\.content-'; }
: >"$work/export.zip"
python3 -I "$work/fake-sill.py" "$work/export.zip" "$work/port" & server=$!; disown "$server"
trap 'kill $server 2>/dev/null; cleanup' EXIT
for _ in $(seq 50); do [[ -s "$work/port" ]] && break; sleep 0.1; done
export SILL_API="http://127.0.0.1:$(cat "$work/port")" SILL_EMAIL=admin@example.org SILL_PASSWORD=x
d="$(case_dir export-new)"; edit "$d" 'new_entry()'

make_zip "$d"; fresh_repo
out="$("$work/repo/scripts/content-export" 2>&1)" && code=0 || code=$?
if [[ "$code" == 0 ]] && cmp -s "$d/entries.jsonl" "$work/repo/content/entries.jsonl" && [[ -f "$work/repo/content/README.md" ]]; then
  echo "ok   export of an archive with an empty media/ folder replaces the export (exit 0)"
else echo "FAIL export with empty media/: $code $out"; fails=$((fails + 1)); fi

make_zip "$d" README.md; fresh_repo
out="$("$work/repo/scripts/content-export" 2>&1)" && code=0 || code=$?
if [[ "$code" != 0 && "$out" == *"unexpected file in the export: README.md"* ]] && same_as_before; then
  echo "ok   archive with an unexpected README.md is refused and content/ is unchanged"
else echo "FAIL archive with README.md: $code $out"; fails=$((fails + 1)); fi

make_zip "$d"; fresh_repo
out="$(python3 -I - "$work/repo/scripts/content-export" 2>&1 <<'EOF'
import os, runpy, sys
real = os.rename
def failing(src, dst, *a, **kw):  # moving the new entries.jsonl into content/ fails
    if ".content-stage-" in str(src) and os.path.basename(dst) == "entries.jsonl":
        raise OSError("injected failure")
    return real(src, dst, *a, **kw)
os.rename = failing
sys.argv = [sys.argv[1]]
runpy.run_path(sys.argv[0], run_name="__main__")
EOF
)" && code=0 || code=$?
if [[ "$code" != 0 && "$out" == *"injected failure"* ]] && same_as_before; then
  echo "ok   a failed move during the swap restores the previous export"
else echo "FAIL rollback: $code $out"; fails=$((fails + 1)); fi

make_zip "$d"; fresh_repo
out="$(python3 -I - "$work/repo/scripts/content-export" 2>&1 <<'EOF'
import os, runpy, sys
real = os.rename
def interrupting(src, dst, *a, **kw):  # an interrupt lands just after entries.jsonl is moved aside
    result = real(src, dst, *a, **kw)
    if os.path.basename(str(src)) == "entries.jsonl" and ".content-previous-" in str(dst):
        print("INJECTED-INTERRUPT-AFTER-MOVE", file=sys.stderr)
        raise KeyboardInterrupt
    return result
os.rename = interrupting
sys.argv = [sys.argv[1]]
runpy.run_path(sys.argv[0], run_name="__main__")
EOF
)" && code=0 || code=$?
if [[ "$code" != 0 && "$out" == *"INJECTED-INTERRUPT-AFTER-MOVE"* ]] && same_as_before; then
  echo "ok   an interrupt after moving a file aside restores the previous export"
else echo "FAIL interrupted rollback: $code $out"; fails=$((fails + 1)); fi

if (( fails )); then echo "$fails failed"; exit 1; fi
echo "all passed"
