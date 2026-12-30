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
# file, which also lists the index.ts lines the script added. It refuses to
# refresh or remove a sill-site/ folder (or link) that does not carry the
# marker, refuses a first install when index.ts already mentions the theme,
# and --remove deletes only the lines the marker lists. On install the new
# index.ts is prepared in a temporary file and moved into place only after
# the theme has been copied, so a failed copy leaves index.ts as it was.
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
# Some clients ask for /favicon.ico without a link, so the icon also lies in Sill's public folder.
icon="$here/theme/icons/favicon.ico"
public_icon="$sill/web/public/favicon.ico"
# Whether the public icon is the unchanged copy an earlier run made.
icon_is_ours() {
  [[ ! -L "$public_icon" ]] && grep -qxF favicon "$target/$marker" 2>/dev/null && cmp -s "$target/icons/favicon.ico" "$public_icon"
}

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

# Prepare a new index.ts in a temporary file beside it; print its path.
prepare_index() { # <awk program> ; the old index is read from $index
  local tmp
  tmp="$(mktemp "$index.XXXXXX")" && [[ -n "$tmp" ]] || return 1
  cp -p "$index" "$tmp" && awk "$1" "$index" >"$tmp" || { rm -f "$tmp"; return 1; }
  echo "$tmp"
}
have() { grep -qxF -- "$1" "$index"; }

if [[ "$mode" == "--remove" ]]; then
  if [[ ! -d "$target" ]]; then
    echo "nothing to remove: $key is not mounted in $sill"
    exit 0
  fi
  # Drop exactly the lines the marker says this script added.
  L1="" L2="" L3=""
  while IFS= read -r name; do
    case "$name" in import) L1="$l_import" ;; const) L2="$l_const" ;; entry) L3="$l_entry" ;; esac
  done <"$target/$marker"
  if [[ -n "$L1$L2$L3" ]]; then
    tmp="$(L1="$L1" L2="$L2" L3="$L3" prepare_index '
      ($0 == ENVIRON["L1"] && $0 != "") || ($0 == ENVIRON["L2"] && $0 != "") || ($0 == ENVIRON["L3"] && $0 != "") { next }
      { print }
    ')" && mv "$tmp" "$index" || { echo "could not rewrite $index; nothing was removed" >&2; exit 1; }
  fi
  # Only the copy this script made, and only while nobody changed it.
  if icon_is_ours; then rm -f "$public_icon"; fi
  rm -rf "$target"
  echo "removed $key from $sill"
  exit 0
fi
[[ "$mode" == "install" ]] || usage

# 1. Validate before changing anything.
recorded=""
if [[ -d "$target" ]]; then
  recorded="$(cat "$target/$marker")"
elif grep -qwE -- "$ident|sillSite" "$index" || grep -qF -- "$key" "$index"; then
  # First install: index.ts must not already name the theme, or remove would
  # later take out lines this script did not add.
  echo "refusing: $index already mentions $key or $ident; remove those lines or register the theme by hand" >&2
  exit 1
fi
need_import=0; need_const=0; need_entry=0
have "$l_import" || need_import=1
have "$l_const" || need_const=1
have "$l_entry" || need_entry=1
for pair in "$a_import" "$a_const" "$a_entry"; do
  grep -qF -- "$pair" "$index" || { echo "could not find \"$pair\" in $index; register the theme by hand" >&2; exit 1; }
done

# 2. Prepare the registration: each missing line once, after its anchor.
tmp=""
if (( need_import + need_const + need_entry > 0 )); then
  tmp="$(N1=$need_import N2=$need_const N3=$need_entry \
  L1="$l_import" L2="$l_const" L3="$l_entry" A1="$a_import" A2="$a_const" A3="$a_entry" prepare_index '
    { print }
    ENVIRON["N1"] == 1 && !d1 && index($0, ENVIRON["A1"]) == 1 { print ENVIRON["L1"]; d1 = 1 }
    ENVIRON["N2"] == 1 && !d2 && index($0, ENVIRON["A2"]) == 1 { print ENVIRON["L2"]; d2 = 1 }
    ENVIRON["N3"] == 1 && !d3 && index($0, ENVIRON["A3"]) == 1 { print ENVIRON["L3"]; d3 = 1 }
    END { if ((ENVIRON["N1"] == 1 && !d1) || (ENVIRON["N2"] == 1 && !d2) || (ENVIRON["N3"] == 1 && !d3)) exit 1 }
  ')" || { echo "could not register the theme in $index; it was left as it was" >&2; exit 1; }
fi

# 3. Copy the theme and write the marker (a copy, not a link: Vite resolves a
#    link to its real path, and the theme's ../../lib imports only resolve
#    inside the checkout). The marker lists what this script added.
created=0
[[ -d "$target" ]] || created=1
# An icon somebody else put there, or changed, is left alone.
own_icon="" old_icon=""
if [[ ! -e "$public_icon" && ! -L "$public_icon" ]]; then own_icon=new
elif icon_is_ours; then own_icon=refresh old_icon="$(cksum <"$public_icon")"; fi
names="$( { printf '%s\n' "$recorded"
  (( need_import )) && echo import
  (( need_const )) && echo const
  (( need_entry )) && echo entry
  true; } | grep -xE 'import|const|entry' | sort -u || true)"
if ! { mkdir -p "$target" &&
       printf '%s\n' "$names" >"$target/$marker" &&
       rsync -a --checksum --delete --exclude README.md --exclude "$marker" "$here/theme/" "$target/"; }; then
  [[ -n "$tmp" ]] && rm -f "$tmp"
  (( created )) && rm -rf "$target"
  echo "could not copy the theme to $target; $index was left as it was" >&2
  exit 1
fi

# 4. Only now publish the registration.
if [[ -n "$tmp" ]]; then
  mv "$tmp" "$index" || { rm -f "$tmp"; echo "could not update $index" >&2; exit 1; }
fi

# 5. Put the icon in place in one step, then record it. Checked again here,
#    because somebody may have put an icon there meanwhile; ln never replaces one.
if [[ -n "$own_icon" ]]; then
  mkdir -p "$(dirname "$public_icon")"
  tmp_icon="$(mktemp "$public_icon.XXXXXX")"
  trap 'rm -f "$tmp_icon"' EXIT
  cp "$icon" "$tmp_icon"
  chmod 644 "$tmp_icon"
  placed=0
  if [[ "$own_icon" == new ]]; then
    if ln "$tmp_icon" "$public_icon" 2>/dev/null; then placed=1
    elif [[ ! -e "$public_icon" && ! -L "$public_icon" ]]; then echo "could not write $public_icon" >&2; exit 1; fi
  elif [[ ! -L "$public_icon" && "$(cksum <"$public_icon")" == "$old_icon" ]]; then
    mv "$tmp_icon" "$public_icon"
    placed=1
  fi
  if (( placed )); then echo favicon >>"$target/$marker"; else echo "kept the icon that is already at $public_icon" >&2; fi
fi

echo "theme $key is in $target and registered in web/src/themes/index.ts"
echo "run Sill with SITE_THEME=$key (see README.md)"
