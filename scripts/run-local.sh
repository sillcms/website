#!/usr/bin/env bash
# Mount this theme into a Sill checkout for local use, then (optionally) run it.
#
#   scripts/run-local.sh <path-to-sill-checkout>          copy the theme in and register it
#   scripts/run-local.sh <path-to-sill-checkout> --remove take it out again
#
# Sill registers themes statically in web/src/themes/index.ts, so a theme from
# another repository cannot be loaded by configuration alone today. This script
# copies theme/ to web/src/themes/sill-site/ in the checkout and adds the
# registration lines to index.ts. Both changes are local to that checkout and
# are not meant to be committed there. Running it again refreshes the copy and
# leaves the registration as it is, so it is safe to run after every edit.
set -euo pipefail

key="sill-site"
ident="sillSiteTheme"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

usage() {
  echo "usage: $0 <path-to-sill-checkout> [--remove]" >&2
  exit 2
}

[[ $# -ge 1 ]] || usage
sill="$(cd "$1" && pwd)"
mode="${2:-install}"
index="$sill/web/src/themes/index.ts"
target="$sill/web/src/themes/$key"

[[ -f "$index" ]] || { echo "not a Sill checkout (no web/src/themes/index.ts): $sill" >&2; exit 1; }

if [[ "$mode" == "--remove" ]]; then
  rm -rf "$target"
  # Drop exactly the lines this script adds.
  tmp="$(mktemp)"
  grep -v -e "^import \* as $ident from \"./$key\";$" \
    -e "^const sillSite: Theme = $ident;$" \
    -e "^  \"$key\": sillSite,$" "$index" >"$tmp" || true
  cat "$tmp" >"$index"
  rm -f "$tmp"
  echo "removed $key from $sill"
  exit 0
fi
[[ "$mode" == "install" ]] || usage

# 1. Copy the theme (a copy, not a link: Vite resolves a link to its real path,
#    and the theme's ../../lib imports only resolve inside the checkout).
mkdir -p "$target"
rsync -a --delete --exclude README.md "$here/theme/" "$target/"

# 2. Register it once. Each edit checks for its own line first.
add_after() { # <line to add> <start of the line to add it after (plain text)>
  local line="$1" anchor="$2"
  grep -qxF "$line" "$index" && return 0
  local tmp
  tmp="$(mktemp)"
  LINE="$line" ANCHOR="$anchor" awk '
    { print }
    !done && index($0, ENVIRON["ANCHOR"]) == 1 { print ENVIRON["LINE"]; done = 1 }
    END { if (!done) exit 1 }
  ' "$index" >"$tmp" || { rm -f "$tmp"; echo "could not find \"$anchor\" in $index; register the theme by hand" >&2; exit 1; }
  cat "$tmp" >"$index"
  rm -f "$tmp"
}

add_after "import * as $ident from \"./$key\";" 'import * as starterTheme from "./starter";'
add_after "const sillSite: Theme = $ident;" 'const starter: Theme = starterTheme;'
add_after "  \"$key\": sillSite," 'export const themes: Record<string, Theme>'

echo "theme $key is in $target and registered in web/src/themes/index.ts"
echo "run Sill with SITE_THEME=$key (see README.md)"
