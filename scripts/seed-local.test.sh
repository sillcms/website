#!/usr/bin/env bash
# Tests for seed-local.py against a throwaway admin API. Run: scripts/seed-local.test.sh
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$here/scripts/seed-local.py"
work="$(mktemp -d)" || { echo "mktemp failed" >&2; exit 1; }
trap 'kill "$server" 2>/dev/null; rm -rf "$work"' EXIT
fails=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fails=$((fails + 1)); }

cat >"$work/fake-admin.py" <<'PY'
import hashlib, http.server, json, re, sys, urllib.parse, uuid

state_path, port_file = sys.argv[1], sys.argv[2]
prefix = "/api/v1/admin"

def load():
    with open(state_path) as f:
        return json.load(f)

def save(state):
    with open(state_path, "w") as f:
        json.dump(state, f)

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, value, status=200, etag=None, cookie=False):
        body = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        if etag is not None:
            self.send_header("ETag", etag)
        if cookie:
            self.send_header("set-cookie", "sid=1; Path=/")
        self.end_headers()
        self.wfile.write(body)

    def request_path(self):
        parts = urllib.parse.urlsplit(self.path)
        return parts.path.removeprefix(prefix), urllib.parse.parse_qs(parts.query)

    def entry(self, state, entry_id):
        return state["entries"].get(entry_id)

    def do_POST(self):
        path, _ = self.request_path()
        length = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(length)
        state = load()
        if path == "/session":
            self.reply({}, cookie=True)
            return
        if path == "/entries":
            data = json.loads(body or b"{}")
            entry_id = "entry-" + str(state["next_entry"])
            state["next_entry"] += 1
            entry = {"id": entry_id, "status": "draft", **data}
            state["entries"][entry_id] = entry
            save(state)
            self.reply({"data": entry}, 201)
            return
        if path == "/media":
            match = re.search(rb'filename="([^"]+)"', body)
            name = (match.group(1).decode() if match else "upload.bin")
            payload = re.search(rb"\r\n\r\n(.*)\r\n--", body, re.DOTALL)
            media = {
                "id": str(uuid.uuid4()), "filename": name, "mime": "image/png", "width": 240, "height": 80,
                "alt": "", "url": "/media/" + str(state["uploads"] + 1) + "/" + name,
                "sha256": hashlib.sha256(payload.group(1) if payload else body).hexdigest(),
            }
            state["media"].append(media)
            state["uploads"] += 1
            save(state)
            self.reply({"data": media}, 201)
            return
        match = re.fullmatch(r"/entries/([^/]+)/(status|draft/publish)", path)
        if match:
            entry = self.entry(state, match.group(1))
            if entry is None:
                self.reply({"error": "missing"}, 404)
                return
            entry["status"] = "published"
            save(state)
            self.reply({"data": entry})
            return
        self.reply({"error": "unhandled POST " + path}, 404)

    def do_GET(self):
        path, query = self.request_path()
        state = load()
        if path == "/entries":
            want = (query.get("q") or [""])[0]
            rows = [e for e in state["entries"].values() if e.get("type") == "page" and e.get("lang") == "en" and want.lower() in (e.get("slug") + " " + e.get("title", "")).lower()]
            self.reply({"data": rows})
            return
        match = re.fullmatch(r"/entries/([^/]+)", path)
        if match:
            entry = self.entry(state, match.group(1))
            if entry is None:
                self.reply({"error": "missing"}, 404)
                return
            self.reply({"data": entry}, etag='"1"')
            return
        if path == "/media":
            q = (query.get("q") or [""])[0].lower()
            kind = (query.get("type") or [""])[0]
            rows = [m for m in state["media"] if q in m["filename"].lower() and (not kind or (kind == "image") == m["mime"].startswith("image/"))]
            limit = int((query.get("limit") or ["50"])[0])
            offset = int((query.get("offset") or ["0"])[0])
            self.reply({"data": rows[offset:offset + limit], "total": len(rows), "total_bytes": 0})
            return
        if path == "/globals":
            rows = [{"id": "g1", "key": "footer_text", "label": "Footer text", "type": "text", "public": True, "values": {}}] if state["footer"] else []
            self.reply({"data": rows})
            return
        self.reply({"error": "unhandled GET " + path}, 404)

    def do_PUT(self):
        path, _ = self.request_path()
        length = int(self.headers.get("content-length") or 0)
        data = json.loads(self.rfile.read(length) or b"{}")
        state = load()
        match = re.fullmatch(r"/entries/([^/]+)", path)
        if match:
            entry = self.entry(state, match.group(1))
            if entry is None:
                self.reply({"error": "missing"}, 404)
                return
            entry.update(data)
            save(state)
            self.reply({"data": entry}, etag='"2"')
            return
        if re.fullmatch(r"/menus/(main|footer)/en", path):
            state.setdefault("menus", {})[path] = data
            save(state)
            self.reply({"data": data})
            return
        if path == "/globals/g1" and state["footer"]:
            state["footer_value"] = data.get("values", {}).get("en")
            save(state)
            self.reply({"data": data})
            return
        self.reply({"error": "unhandled PUT " + path}, 404)

srv = http.server.HTTPServer(("127.0.0.1", 0), H)
with open(port_file, "w") as f:
    f.write(str(srv.server_address[1]))
srv.serve_forever()
PY

reset_state() { # <home present:true|false> <footer present:true|false>
  python3 -I - "$work/state.json" "$1" "$2" <<'PY'
import json, sys
path, home, footer = sys.argv[1], sys.argv[2] == "true", sys.argv[3] == "true"
entries = {}
if home:
    entries["home-id"] = {"id": "home-id", "type": "page", "lang": "en", "slug": "home", "title": "Home", "body": [], "status": "published"}
with open(path, "w") as f:
    json.dump({"entries": entries, "next_entry": 1, "media": [], "uploads": 0, "footer": footer, "menus": {}, "footer_value": ""}, f)
PY
}
state_value() { python3 -I - "$work/state.json" "$1" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    value = json.load(f)
for part in json.loads(sys.argv[2]):
    value = value[part]
print(value)
PY
}
run_seed() {
  out="$(SILL_API="$SILL_API" SILL_EMAIL=admin@example.test SILL_PASSWORD=x python3 "$script" 2>&1)" && code=0 || code=$?
}

add_media() { # <filename> <sha256> <url>
  python3 -I - "$work/state.json" "$1" "$2" "$3" <<'PY'
import json, sys, uuid
path, filename, sha256, url = sys.argv[1:5]
with open(path) as f:
    state = json.load(f)
state["media"].append({"id": str(uuid.uuid4()), "filename": filename, "mime": "image/png", "width": 240, "height": 80, "alt": "", "url": url, "sha256": sha256})
with open(path, "w") as f:
    json.dump(state, f)
PY
}
media_sha() { python3 -I - "$work/state.json" "$1" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    state = json.load(f)
print(next(m["sha256"] for m in state["media"] if m["filename"] == sys.argv[2]))
PY
}

theme_logo_src() { python3 -I - "$work/state.json" "$1" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    state = json.load(f)
logos = next(b["logos"] for b in state["entries"]["entry-1"]["body"] if b.get("_type") == "sectionLogos")
print(logos[int(sys.argv[2])]["src"])
PY
}

reset_state true true
python3 -I "$work/fake-admin.py" "$work/state.json" "$work/port" & server=$!; disown "$server"
for _ in $(seq 50); do [[ -s "$work/port" ]] && break; sleep 0.1; done
[[ -s "$work/port" ]] || { echo "fake admin did not start" >&2; exit 1; }
SILL_API="http://127.0.0.1:$(cat "$work/port")"

run_seed
[[ "$code" == 0 ]] && ok "first seed succeeds" || { bad "first seed succeeds"; echo "$out"; }
[[ "$(state_value '["uploads"]')" == 3 ]] && ok "first seed uploads three placeholders" || bad "first seed uploads three placeholders"
run_seed
[[ "$code" == 0 ]] && ok "reseed succeeds" || { bad "reseed succeeds"; echo "$out"; }
[[ "$(state_value '["uploads"]')" == 3 ]] && ok "reseed reuses the placeholders" || bad "reseed reuses the placeholders"
[[ "$(state_value '["footer_value"]')" == "An open-source CMS in Go and Astro. MIT licensed." ]] && ok "footer text is written" || bad "footer text is written"

logo_one_sha="$(media_sha logo-one.png)"
wrong_sha=0000000000000000000000000000000000000000000000000000000000000000

reset_state true true
add_media logo-one.png "$wrong_sha" /media/impostor/logo-one.png
run_seed
if [[ "$code" == 0 && "$(state_value '["uploads"]')" == 3 ]]; then
  ok "same name and dimensions with different pixels is not reused"
else
  bad "same name and dimensions with different pixels is not reused"; echo "exit $code: $out"
fi

reset_state true true
for n in $(seq 1 100); do add_media logo-one.png "$wrong_sha" "/media/old-$n/logo-one.png"; done
add_media logo-one.png "$logo_one_sha" /media/owned/logo-one.png
run_seed
if [[ "$code" == 0 && "$(state_value '["uploads"]')" == 2 && "$(theme_logo_src 0)" == "/media/owned/logo-one.png" ]]; then
  ok "a placeholder after the first page of media is reused"
else
  bad "a placeholder after the first page of media is reused"; echo "exit $code: $out"
fi

reset_state false true
run_seed
if [[ "$code" != 0 && "$out" == *"no page with slug 'home'"* && "$(state_value '["uploads"]')" == 0 && "$(state_value '["next_entry"]')" == 1 ]]; then
  ok "missing home page fails before writes"
else
  bad "missing home page fails before writes"; echo "exit $code: $out"
fi

reset_state true false
run_seed
if [[ "$code" != 0 && "$out" == *"no 'footer_text' global"* && "$(state_value '["uploads"]')" == 0 && "$(state_value '["next_entry"]')" == 1 ]]; then
  ok "missing footer global fails before writes"
else
  bad "missing footer global fails before writes"; echo "exit $code: $out"
fi

echo
if ((fails)); then echo "$fails failed"; exit 1; fi
echo "all passed"
