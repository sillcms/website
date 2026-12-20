# Sill website

The Sill marketing site, built with [Sill](https://github.com/sillcms/sill): its theme, content export and deploy.

Sill is in early access. This repository holds the site's theme and its pages, as a Sill content export; the deploy comes later.

## What is here

| Path | What it is |
|---|---|
| `theme/` | The `sill-site` theme, laid out like Sill's bundled themes (`web/src/themes/starter`) |
| `theme/Layout.astro`, `layout.css` | The page frame: fonts, header with the `main` menu, footer with the `footer` menu and the footer text global, buttons |
| `theme/singular.astro`, `page-home.astro` | Pages and posts; the home page (slug `home`) adds the violet hero band and the split-flap board beside its last call to action |
| `theme/sections.css` | The look of Sill's page sections: hero, columns, cards, call to action, FAQ, quote, logos, install command, comparison table |
| `theme/components/` | The logo (inline SVG) and the split-flap cache board (HTML and CSS only) |
| `theme/tokens.ts` | Colour tokens; `tokens.test.ts` holds every text pair to WCAG AA |
| `theme/fonts/` | Schibsted Grotesk and Fragment Mono, self-hosted (SIL Open Font License) |
| `scripts/run-local.sh` | Mounts the theme into a Sill checkout |
| `scripts/seed-local.py` | Fills a local Sill with a test page, placeholder home sections, menus and the footer text |
| `content/` | The pages (home, features, live or static, Sill and WordPress) as Sill exported them; see [content/README.md](content/README.md) |
| `scripts/build-content.py` | Sets the menus and footer globals on an install through the admin API (never the pages) |
| `scripts/content-export` | Exports the pages from an install into `content/` and checks them |
| `scripts/content-check` | Fails on a local path, email address, named quote, listed personal name, unpublished page, image without alt text or a manifest that does not match the export |

The theme has no inline JavaScript or CSS: no `<style>` element, no `style` attribute and no inline `<script>`, so it
runs under a strict Content Security Policy. Styles are `.css` files, each rule scoped to
`html[data-theme="sill-site"]`, because a Sill build bundles every theme's CSS. The design has one colour scheme,
light, so the theme pins it and has no dark-mode toggle.

## Run it locally

You need a Sill checkout and what Sill itself needs to run (see its README).

1. Mount the theme into the checkout:

   ```sh
   scripts/run-local.sh ../sill
   ```

   Sill registers themes statically in `web/src/themes/index.ts`; a theme from another repository cannot be loaded
   by configuration yet. So the script copies `theme/` to `web/src/themes/sill-site/` in the checkout and adds the
   theme to `index.ts` there. Both changes are for local use only; do not commit them to Sill. The script is safe to
   run again: it refreshes the copy after each edit here and adds the registration only once. It marks the folder
   it creates with a `.sill-site-mount` file and refuses to touch a `sill-site/` folder (or link) without it.
   `scripts/run-local.sh ../sill --remove` takes both out again.

2. Start Sill with the theme active, for example with Sill's isolated stack:

   ```sh
   (cd ../sill && SITE_THEME=sill-site skills/verify-sill/scripts/vs up)
   ```

   Any other way of running Sill works too, as long as the renderer sees `SITE_THEME=sill-site`.

3. Add the test content (local databases only: it replaces the home page body and the `main` and `footer` menus):

   ```sh
   SILL_API=<api url> SILL_EMAIL=<admin email> SILL_PASSWORD=<password> python3 scripts/seed-local.py
   ```

   With `vs up`, the API URL is printed on start and the admin is `admin@verify.test` with the password it prints.

4. Open the site: `/` shows the header, menu, footer and the home look; `/theme-test/` holds one of each page section.

After editing the theme, run step 1 again. The front door caches pages, so clear the cache in the admin (or open the
renderer's own URL) to see a change at once.

## Rebuild the site from this repository

1. Mount the theme and start Sill (steps 1 and 2 above) on an install with no pages yet.
2. Import the pages, as an administrator with the install's `DATABASE_URL`, from the Sill checkout's `api/` folder:
   `go run ./cmd/sill entries import <this repo>/content/entries.jsonl`.
3. Set the menus and footer globals: `SILL_API=... SILL_EMAIL=... SILL_PASSWORD=... python3 scripts/build-content.py`
   (menus and globals only; it never writes a page, so the export stays the one source of page text).

After editing pages in the admin, run `scripts/content-export` and commit `content/` when the check passes.
[content/README.md](content/README.md) has the details, the capabilities each step needs, and what the import does
not carry yet (media, sillcms/sill#766).

## Checks

From the Sill checkout, after step 1:

```sh
cd web && bun test src/themes/sill-site
```

From this repository:

```sh
scripts/content-check && scripts/content-check.test.sh
```

## Licence

MIT, see [LICENSE](LICENSE). The fonts in `theme/fonts/` are under the SIL Open Font License 1.1.
