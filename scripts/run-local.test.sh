#!/usr/bin/env bash
# Tests for run-local.sh against a throwaway fake Sill checkout. Run: scripts/run-local.test.sh
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$here/run-local.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fails=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fails=$((fails + 1)); }
check() { # <label> <command...>
  local label="$1"; shift
  if "$@" >/dev/null 2>&1; then ok "$label"; else bad "$label"; fi
}

fresh() { # a fake checkout in $work/sill with the anchors the script needs
  rm -rf "$work/sill"
  mkdir -p "$work/sill/web/src/themes"
  cat >"$work/sill/web/src/themes/index.ts" <<'TS'
import * as starterTheme from "./starter";

const starter: Theme = starterTheme;

export const themes: Record<string, Theme> = {
  starter,
};
TS
  idx="$work/sill/web/src/themes/index.ts"
}
count() { grep -cxF -- "$1" "$idx"; }
run() { "$script" "$work/sill" "$@"; }

# install twice: registered once, copy present, marker present
fresh
run >/dev/null && run >/dev/null
check "install twice succeeds" test -f "$work/sill/web/src/themes/sill-site/index.ts"
check "install twice: marker" test -f "$work/sill/web/src/themes/sill-site/.sill-site-mount"
[[ "$(count 'import * as sillSiteTheme from "./sill-site";')" == 1 ]] && ok "install twice: one import" || bad "install twice: one import"
[[ "$(count '  "sill-site": sillSite,')" == 1 ]] && ok "install twice: one entry" || bad "install twice: one entry"

# unrelated edits to index.ts survive install and remove
printf '// my own note\nexport const mine = 1;\n' >>"$idx"
sed -i.bak 's|^  starter,$|  starter,\n  mine,|' "$idx" && rm -f "$idx.bak"
run >/dev/null
check "unrelated edit survives install" grep -qxF 'export const mine = 1;' "$idx"
check "unrelated entry survives install" grep -qxF '  mine,' "$idx"

# remove twice
run --remove >/dev/null && run --remove >/dev/null
check "remove twice succeeds" test ! -e "$work/sill/web/src/themes/sill-site"
[[ "$(count 'import * as sillSiteTheme from "./sill-site";')" == 0 ]] && ok "remove: import gone" || bad "remove: import gone"
check "unrelated edit survives remove" grep -qxF 'export const mine = 1;' "$idx"
check "unrelated entry survives remove" grep -qxF '  mine,' "$idx"
check "starter registration survives remove" grep -qxF 'import * as starterTheme from "./starter";' "$idx"

# missing anchor: refuses, index.ts untouched, nothing copied
fresh
grep -v '^const starter: Theme = starterTheme;$' "$idx" >"$idx.new" && mv "$idx.new" "$idx"
before="$(cksum <"$idx")"
if run >/dev/null 2>&1; then bad "missing anchor refuses"; else ok "missing anchor refuses"; fi
[[ "$(cksum <"$idx")" == "$before" ]] && ok "missing anchor: index.ts untouched" || bad "missing anchor: index.ts untouched"
check "missing anchor: nothing copied" test ! -e "$work/sill/web/src/themes/sill-site"

# unowned folder: refuses install and remove, keeps the files
fresh
mkdir "$work/sill/web/src/themes/sill-site"
echo precious >"$work/sill/web/src/themes/sill-site/mine.txt"
before="$(cksum <"$idx")"
if run >/dev/null 2>&1; then bad "unowned folder: install refuses"; else ok "unowned folder: install refuses"; fi
if run --remove >/dev/null 2>&1; then bad "unowned folder: remove refuses"; else ok "unowned folder: remove refuses"; fi
check "unowned folder: file kept" test -f "$work/sill/web/src/themes/sill-site/mine.txt"
[[ "$(cksum <"$idx")" == "$before" ]] && ok "unowned folder: index.ts untouched" || bad "unowned folder: index.ts untouched"

# symlink: refuses, target of the link kept
fresh
mkdir "$work/elsewhere"; echo precious >"$work/elsewhere/mine.txt"
ln -s "$work/elsewhere" "$work/sill/web/src/themes/sill-site"
if run >/dev/null 2>&1; then bad "symlink: install refuses"; else ok "symlink: install refuses"; fi
if run --remove >/dev/null 2>&1; then bad "symlink: remove refuses"; else ok "symlink: remove refuses"; fi
check "symlink: target kept" test -f "$work/elsewhere/mine.txt"

echo
if ((fails)); then echo "$fails failed"; exit 1; fi
echo "all passed"
