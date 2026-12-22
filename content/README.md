# Site content

The marketing pages as Sill wrote them: an admin export (`format: json`, pages, published only, `include_media`),
unpacked. Edit the pages in the admin, then export again; do not edit these files by hand.

| File | What it is |
|---|---|
| `entries.jsonl` | One page per line: home (`/`), features, live-or-static and sill-vs-wordpress, with their page sections and SEO fields. The format `sill entries import` reads |
| `media.jsonl` | One line per media file the pages use. Empty today: the pages carry no images |
| `media/` | The media files, under their storage keys (absent while there are none) |
| `manifest.json` | Every file with its size and SHA-256 |

Menus (`main`, `footer`) and the globals the theme reads (`footer_text`, `social_links`) are not part of an entry
export. `scripts/build-content.py` sets them on an install; it never writes a page.

## Who can do this

Exporting and importing need an administrator: the export needs `exports:manage`, the import `imports:manage`
(and `sill entries import` runs against the database, so it needs the server's `DATABASE_URL`). Editing the pages
needs only the normal editor roles. This folder holds no credentials, tokens or user accounts; `author_id` in
`entries.jsonl` is an opaque id that an import drops.

## Export

With the install running and an administrator account:

```sh
SILL_API=<api url> SILL_EMAIL=<admin email> SILL_PASSWORD=<password> scripts/content-export
```

It starts the admin export (`POST /api/v1/admin/exports` with `include_media`), downloads the zip, unpacks it
into a temporary folder inside the repository and runs `scripts/content-check` on it there. Only when the check passes does it replace the managed files here (`entries.jsonl`, `media.jsonl`, `media/`, `manifest.json`); this README and any other file in the folder are left alone, and a failed export leaves the folder as it was. It refuses a symlinked `content/`. `manifest.json` records when the export ran; the script keeps the committed one
when nothing else changed, so exporting an unchanged install leaves this folder unchanged. Commit only when
`scripts/content-check` passes.

## Import into a fresh install

On an install with no pages at these slugs (an existing `home` page conflicts and fails the whole import):

```sh
cd <sill checkout>/api
go run ./cmd/sill entries import --dry-run <this repo>/content/entries.jsonl
go run ./cmd/sill entries import <this repo>/content/entries.jsonl
```

Run it with the install's `DATABASE_URL`, from the same Sill version as the server (see Sill's `sill-cli` skill).
The pages are imported published. Then set the menus and globals:

```sh
SILL_API=<api url> SILL_EMAIL=<admin email> SILL_PASSWORD=<password> python3 scripts/build-content.py
```

That script sets the `main` and `footer` menus and the `footer_text` and `social_links` globals only. It does not
touch pages, so `entries.jsonl` is the one source of page text and an edit made in the admin and exported is not
undone by a rebuild. To set them by hand instead, use the menu labels and addresses in `scripts/build-content.py`;
set `footer_text` to `An open-source CMS in Go and Astro. MIT licensed. In early access.` and `social_links` to
one link labelled `GitHub` whose address is `https://github.com/sillcms/sill`. The theme reads both globals in the
default language.

### Media

`sill entries import` reads `entries.jsonl` only: it does not read `media.jsonl` or the files, so images would not
come across. The pages use no images today, so nothing is lost. Importing the media is sillcms/sill#766. Until it
lands, do not add images to the pages expecting this export to carry them.

## Check

```sh
scripts/content-check            # this folder
scripts/content-check.test.sh    # the check's own tests
```

It fails on a local path (home and system folders, drive-letter and UNC paths, the home-directory shorthand, file links), an email address, a
named quote, a person's name in an author or uploader field, a page that is not published, an image without its own
alt text, or a manifest that does not match the export. Paths, emails and names are looked for in every decoded
string of `entries.jsonl`, `media.jsonl` and `manifest.json` (so JSON escapes do not hide them) and in the raw text
of any other file here.

Alt text: the image fields Sill's page sections and body blocks use are checked: image and gallery blocks,
`sectionHero.image`, the cards' `image`, `sectionQuote.photo` and each `sectionLogos` logo. Each needs its own `alt`
in the entry (or `decorative: true` with an empty alt), not one borrowed from the media library, which holds the
default language's text; an image anywhere else fails as unknown. A record in `media.jsonl` needs alt text too. The
check can see that alt text is there, not that it is written in the entry's language: a person checks that.

The manifest must list every managed file (`entries.jsonl`, `media.jsonl`, each file under `media/`) once with its
size and SHA-256, list nothing that is missing, leave nothing unlisted or linked in the folder, and state an
`entries` count equal to the lines in `entries.jsonl`.

### Personal names

**No script can recognise every personal name.** `scripts/content-check` finds only the names it is given, email
addresses and named quotes. Read the export (`entries.jsonl`, and the diff) yourself before every commit.

To have the check look for particular names, such as yours and your team's, put one per line in a file kept outside
this repository and name it in `CONTENT_CHECK_NAMES_FILE`:

```sh
CONTENT_CHECK_NAMES_FILE=<names file outside the repo> scripts/content-check
```

The check reads nothing from `git config`, so its result does not depend on whose machine runs it, and it refuses a
names file inside the repository so the names are never committed.
