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
#
# Ownership: the script marks the folder it creates with a .sill-site-mount
# file. It refuses to refresh or remove a sill-site/ folder (or link) that does
# not carry the marker, and it never edits index.ts before every anchor it
# needs has been found. index.ts is replaced through a temporary file and mv.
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

marker=".sill-site-mount"

[[ -f "$index" ]] || { echo "not a Sill checkout (no web/src/themes/index.ts): $sill" >&2; exit 1; }

# Refuse anything this script did not create: a link, or a folder without the marker.
if [[ -L "$target" ]]; then
  echo "refusing: $target is a symbolic link, not a folder this script created" >&2
  exit 1
fi
if [[ -e "$target" && ! -f "$target/$marker" ]]; then
  echo "refusing: $target exists and has no $marker file, so this script did not create it" >&2
  exit 1
fi

# Lines this script adds to index.ts, each with the line it goes after.
l_import="import * as $ident from \"./$key\";"
l_const="const sillSite: Theme = $ident;"
l_entry="  \"$key\": sillSite,"
a_import='import * as starterTheme from "./starter";'
a_const='const starter: Theme = starterTheme;'
a_entry='export const themes: Record<string, Theme>'

# Write a new index.ts through a temporary file beside it, then move it into place.
replace_index() { # <awk program> ; the old index is read from $index
  local tmp
  tmp="$(mktemp "$index.XXXXXX")"
  cp -p "$index" "$tmp"
  if ! awk "$1" "$index" >"$tmp"; then
    rm -f "$tmp"
    return 1
  fi
  mv "$tmp" "$index"
}

if [[ "$mode" == "--remove" ]]; then
  if [[ ! -d "$target" ]]; then
    echo "nothing to remove: $key is not mounted in $sill"
    exit 0
  fi
  # Drop exactly the lines this script adds.
  L1="$l_import" L2="$l_const" L3="$l_entry" replace_index '
    $0 == ENVIRON["L1"] || $0 == ENVIRON["L2"] || $0 == ENVIRON["L3"] { next }
    { print }
  ' || { echo "could not rewrite $index; nothing was removed" >&2; exit 1; }
  rm -rf "$target"
  echo "removed $key from $sill"
  exit 0
fi
[[ "$mode" == "install" ]] || usage

# 1. Check every anchor before changing anything.
for pair in "$a_import" "$a_const" "$a_entry"; do
  grep -qF -- "$pair" "$index" || { echo "could not find \"$pair\" in $index; register the theme by hand" >&2; exit 1; }
done

# 2. Register it: one pass, each missing line added once, after its anchor.
have() { grep -qxF -- "$1" "$index"; }
need_import=1; need_const=1; need_entry=1
have "$l_import" && need_import=0
have "$l_const" && need_const=0
have "$l_entry" && need_entry=0
if (( need_import + need_const + need_entry > 0 )); then
  N1=$need_import N2=$need_const N3=$need_entry \
  L1="$l_import" L2="$l_const" L3="$l_entry" A1="$a_import" A2="$a_const" A3="$a_entry" replace_index '
    { print }
    ENVIRON["N1"] == 1 && !d1 && index($0, ENVIRON["A1"]) == 1 { print ENVIRON["L1"]; d1 = 1 }
    ENVIRON["N2"] == 1 && !d2 && index($0, ENVIRON["A2"]) == 1 { print ENVIRON["L2"]; d2 = 1 }
    ENVIRON["N3"] == 1 && !d3 && index($0, ENVIRON["A3"]) == 1 { print ENVIRON["L3"]; d3 = 1 }
    END { if ((ENVIRON["N1"] == 1 && !d1) || (ENVIRON["N2"] == 1 && !d2) || (ENVIRON["N3"] == 1 && !d3)) exit 1 }
  ' || { echo "could not register the theme in $index; it was left as it was" >&2; exit 1; }
fi

# 3. Copy the theme (a copy, not a link: Vite resolves a link to its real path,
#    and the theme's ../../lib imports only resolve inside the checkout).
mkdir -p "$target"
touch "$target/$marker"
rsync -a --checksum --delete --exclude README.md --exclude "$marker" "$here/theme/" "$target/"

echo "theme $key is in $target and registered in web/src/themes/index.ts"
echo "run Sill with SITE_THEME=$key (see README.md)"
