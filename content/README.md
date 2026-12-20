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
export. `scripts/build-content.py` sets them on an install.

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

It starts the admin export (`POST /api/v1/admin/exports` with `include_media`), downloads the zip, unpacks it here
and runs `scripts/content-check`. `manifest.json` records when the export ran; the script keeps the committed one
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

That script also rewrites the pages from its own copy; skip it and set the menus by hand if the pages were edited
since.

### Media

`sill entries import` reads `entries.jsonl` only: it does not read `media.jsonl` or the files, so images would not
come across. The pages use no images today, so nothing is lost. Importing the media is sillcms/sill#766. Until it
lands, do not add images to the pages expecting this export to carry them.

## Check

```sh
scripts/content-check            # this folder
scripts/content-check.test.sh    # the check's own tests
```

It fails on a local path, an email address, a personal name (from `git config user.name`, `CONTENT_CHECK_NAMES` or
an untracked `.content-check-names` file), a page that is not published, an image without alt text, or a file that
no longer matches `manifest.json`.
