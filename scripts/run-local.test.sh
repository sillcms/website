#!/usr/bin/env bash
# Tests for run-local.sh against a throwaway fake Sill checkout. Run: scripts/run-local.test.sh
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$here/run-local.sh"
work="$(mktemp -d)" || { echo "mktemp failed" >&2; exit 1; }
[[ -n "$work" && -d "$work" ]] || { echo "mktemp returned no directory" >&2; exit 1; }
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
check "install succeeds" run
check "install again succeeds" run
check "install twice: copy present" test -f "$work/sill/web/src/themes/sill-site/index.ts"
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
check "remove succeeds" run --remove
check "remove again succeeds" run --remove
check "remove twice: folder gone" test ! -e "$work/sill/web/src/themes/sill-site"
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

# pre-existing registration on first install: refuses, index.ts byte-identical
for line in 'import * as sillSiteTheme from "./sill-site";' 'const sillSite: Theme = sillSiteTheme;' \
            '  "sill-site": sillSite,' 'const sillSite = 1;'; do
  fresh
  printf '%s\n' "$line" >>"$idx"
  cp "$idx" "$work/before.ts"
  if run >/dev/null 2>&1; then bad "pre-existing [$line]: refuses"; else ok "pre-existing [$line]: refuses"; fi
  check "pre-existing [$line]: index.ts byte-identical" cmp -s "$idx" "$work/before.ts"
  check "pre-existing [$line]: nothing copied" test ! -e "$work/sill/web/src/themes/sill-site"
done

# remove deletes only lines the script added (recorded in the marker)
fresh
check "partial marker: install" run
printf 'entry\n' >"$work/sill/web/src/themes/sill-site/.sill-site-mount"
check "partial marker: remove" run --remove
[[ "$(count 'import * as sillSiteTheme from "./sill-site";')" == 1 ]] && ok "remove keeps unrecorded line" || bad "remove keeps unrecorded line"
[[ "$(count '  "sill-site": sillSite,')" == 0 ]] && ok "remove drops recorded line" || bad "remove drops recorded line"

# /favicon.ico: some clients ask for it without a link, so it lies in Sill's public folder
fresh
icon="$work/sill/web/public/favicon.ico"
check "tab icon: install" run
check "tab icon: in the public folder" cmp -s "$here/../theme/icons/favicon.ico" "$icon"
check "tab icon: install again" run
check "tab icon: remove" run --remove
check "tab icon: gone after remove" test ! -e "$icon"

fresh
mkdir -p "$work/sill/web/public"
echo own >"$icon"
check "own tab icon: install" run
check "own tab icon: kept by install" grep -qxF own "$icon"
check "own tab icon: remove" run --remove
check "own tab icon: kept by remove" grep -qxF own "$icon"

fresh
check "changed tab icon: install" run
echo changed >"$icon"
check "changed tab icon: remove" run --remove
check "changed tab icon: kept by remove" grep -qxF changed "$icon"

# an icon that is a link, even to the same bytes, belongs to somebody else
fresh
check "linked tab icon: install" run
cp "$here/../theme/icons/favicon.ico" "$work/linked.ico"
rm "$icon" && ln -s "$work/linked.ico" "$icon"
newer="$work/newer"; mkdir -p "$newer" && cp -R "$here/../scripts" "$here/../theme" "$newer/"
echo newer >"$newer/theme/icons/favicon.ico"
check "linked tab icon: refresh" "$newer/scripts/run-local.sh" "$work/sill"
check "linked tab icon: its target kept by refresh" cmp -s "$here/../theme/icons/favicon.ico" "$work/linked.ico"
fresh
check "linked tab icon: install again" run
rm "$icon" && ln -s "$work/linked.ico" "$icon"
check "linked tab icon: remove" run --remove
check "linked tab icon: link kept by remove" test -L "$icon"

# a newer theme icon replaces the copy this script made
fresh
check "newer tab icon: install" run
check "newer tab icon: refresh" "$newer/scripts/run-local.sh" "$work/sill"
check "newer tab icon: copied" grep -qxF newer "$icon"

# an icon that appears while the theme is being copied is kept
fresh
mkdir -p "$work/slow"
printf '#!/bin/sh\nmkdir -p "%s" && echo own >"%s"\nexec "%s" "$@"\n' "$(dirname "$icon")" "$icon" "$(command -v rsync)" >"$work/slow/rsync"; chmod +x "$work/slow/rsync"
PATH="$work/slow:$PATH" run >/dev/null 2>&1 && ok "late tab icon: install" || bad "late tab icon: install"
check "late tab icon: kept" grep -qxF own "$icon"

# the same bytes from somebody else are still somebody else's
fresh
printf '#!/bin/sh\nmkdir -p "%s" && cp "%s" "%s"\nexec "%s" "$@"\n' "$(dirname "$icon")" "$here/../theme/icons/favicon.ico" "$icon" "$(command -v rsync)" >"$work/slow/rsync"
PATH="$work/slow:$PATH" run >/dev/null 2>&1 && ok "late same tab icon: install" || bad "late same tab icon: install"
check "late same tab icon: remove" run --remove
check "late same tab icon: kept by remove" test -f "$icon"

# an icon that cannot be written is an error, not a kept icon
fresh
mkdir -p "$work/sill/web/public" && chmod 555 "$work/sill/web/public"
if run >/dev/null 2>&1; then bad "unwritable public folder: fails"; else ok "unwritable public folder: fails"; fi
chmod 755 "$work/sill/web/public"
check "unwritable public folder: nothing left there" test -z "$(ls -A "$work/sill/web/public")"
check "unwritable public folder: next install" run
check "unwritable public folder: icon there" cmp -s "$here/../theme/icons/favicon.ico" "$icon"

# forced copy failure: index.ts byte-identical, no half-made folder
fresh
mkdir -p "$work/bin"
printf '#!/bin/sh\nexit 23\n' >"$work/bin/rsync"; chmod +x "$work/bin/rsync"
cp "$idx" "$work/before.ts"
if PATH="$work/bin:$PATH" run >/dev/null 2>&1; then bad "copy failure: fails"; else ok "copy failure: fails"; fi
check "copy failure: index.ts byte-identical" cmp -s "$idx" "$work/before.ts"
check "copy failure: no folder left" test ! -e "$work/sill/web/src/themes/sill-site"
check "copy failure: no temp file left" test -z "$(ls "$work/sill/web/src/themes" | grep -v '^index.ts$')"

echo
if ((fails)); then echo "$fails failed"; exit 1; fi
echo "all passed"
