# Sill website

The Sill marketing site, built with [Sill](https://github.com/sillcms/sill): its theme, content export and deploy.

Sill is in early access. This repository holds the site's theme and its pages, as a Sill content export.

## What is here

| Path | What it is |
|---|---|
| `theme/` | The `sill-site` theme, laid out like Sill's bundled themes (`web/src/themes/starter`) |
| `theme/Layout.astro`, `layout.css` | The page frame: fonts, header with the `main` menu, footer with the `footer` menu and the footer text global, buttons |
| `theme/singular.astro`, `page-home.astro` | Pages and posts, and the home page (slug `home`); both hand the body to `components/Sections.astro` |
| `theme/pieces/`, `components/` | The theme's section styles and which component draws each, and one Astro component per design piece; see [How this theme is built](#how-this-theme-is-built) |
| `theme/design.css` | The design's own variables and shared pieces (buttons, badges, demo widgets, bento tiles, scroll reveal) |
| `theme/sections.css` | The look of Sill's own section renderer, for any section no design piece draws (FAQ, quote, logos and the rest) |
| `theme/tokens.ts` | Colour tokens; `tokens.test.ts` holds every text pair to WCAG AA |
| `theme/icons/`, `theme/TabIcon.astro` | The browser tab icon, the "s" of the Sill mark, as SVG and ICO; `run-local.sh` also puts the ICO at `/favicon.ico` |
| `theme/fonts/` | Schibsted Grotesk and Fragment Mono, self-hosted (SIL Open Font License) |
| `scripts/run-local.sh` | Mounts the theme into a Sill checkout |
| `scripts/seed-local.py` | Fills a local Sill with a test page, placeholder home sections, menus and the footer text |
| `content/` | The pages (home, features, live or static, Sill and WordPress) as Sill exported them; see [content/README.md](content/README.md) |
| `scripts/build-content.py` | Sets the menus and footer globals on an install through the admin API (never the pages) |
| `scripts/content-export` | Exports the pages from an install into `content/` and checks them |
| `scripts/content-check` | Fails on a local path, email address, named quote, listed personal name, unpublished page, image without alt text or a manifest that does not match the export |
| `scripts/build-static.py` | Builds the deployable static export in a throwaway Sill install |
| `scripts/upload-media.py` | Uploads media files named in the content export's manifest to an S3-compatible bucket, only when their SHA-256 changed |
| `deploy/headers.template` | The security response headers merged into the static export |

The theme's rendered HTML has no inline JavaScript or CSS: no `<style>` element, no `style` attribute and no inline
`<script>`, so it runs under a strict Content Security Policy. Styles are `.css` files, each rule scoped to
`html[data-theme="sill-site"]`, because a Sill build bundles every theme's CSS. Small client behaviours live in
TypeScript modules and reach the page as external files. The design has one colour scheme, light, so the theme pins
it and has no dark-mode toggle.

## Run it locally

You need a Sill checkout and what Sill itself needs to run (see its README).

1. Mount the theme into the checkout:

   ```sh
   scripts/run-local.sh ../sill
   ```

   Sill registers themes statically in `web/src/themes/index.ts`; a theme from another repository cannot be loaded
   by configuration yet. So the script copies `theme/` to `web/src/themes/sill-site/` in the checkout and adds the
   theme to `index.ts` there. It also copies the tab icon to `web/public/favicon.ico`, unless that file is already
   there. These changes are for local use only; do not commit them to Sill. The script is safe to
   run again: it refreshes the copy after each edit here and adds the registration only once. It marks the folder
   it creates with a `.sill-site-mount` file and refuses to touch a `sill-site/` folder (or link) without it.
   `scripts/run-local.sh ../sill --remove` takes them out again, except an icon that was changed since.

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
[content/README.md](content/README.md) has the details, the capabilities each step needs, and how to import media files.

## Build the static export

`scripts/build-static.py` builds the deployable export without touching the Sill checkout it reads. It copies the checkout, mounts this theme in the copy, starts a throwaway PostgreSQL container, imports `content/entries.jsonl`, sets the menus and footer globals, runs the API in static mode, and waits for the static build that contains them. When the script exits, including after Ctrl+C or SIGTERM, it removes the container, stops the Sill server and every process it started, and removes that folder and the staging folder.

The output folder must not exist yet: the script refuses an existing file, folder or symlink of that name before it starts. Build each export into a new folder and point the host at it. The export is assembled in a hidden staging folder beside the output and renamed into place once, when it is complete.

You need Python 3, Docker, Go, Bun and rsync. Build a preview export with:

```sh
SITE_URL=https://example.com \
MEDIA_PUBLIC_URL=https://media.example.com \
SITE_NOINDEX=1 \
python3 scripts/build-static.py ../sill static-export   # a folder that does not exist yet
```

Use the site's real public address for `SITE_URL` and the public address of the media bucket for `MEDIA_PUBLIC_URL` in a production build. `MEDIA_PUBLIC_URL` may stay unset only while `content/` has no media files. Leave `SITE_NOINDEX` unset for production; `SITE_NOINDEX=1` makes Sill write `X-Robots-Tag: noindex, nofollow` and a disallowing `robots.txt` for a preview build.

`scripts/build-static.test.py <sill checkout>` checks the output refusal, the process cleanup and an interrupt during `docker create`, then runs real Docker builds one after another, interrupts them during database startup, the content import and the static export, and checks that no build container, process, temporary copy, staging folder or output remains, and that a similarly named decoy container is still running.

The export holds `index.html` and one directory per page, the Markdown, feed, sitemap and agent files, the theme assets, `404.html`, `_redirects` and `_headers`. The build merges `deploy/headers.template` into the `/*` rule in Sill's generated `_headers`. Its Content Security Policy has no `unsafe-inline`; `'wasm-unsafe-eval'` lets the search page run its index, a WebAssembly file on the same site; `img-src` allows `'self'`, the `data:` placeholders Sill uses and the origin of `MEDIA_PUBLIC_URL`.

`content/` has no media records or files, because the pages use no uploaded images. The build imports `content/entries.jsonl` only; once a page uses an image, the build has to import the folder with `sill entries import --bundle` instead.

## Upload media

`scripts/upload-media.py` reads only files under `media/` that `content/manifest.json` lists, checks each file's size and SHA-256 against the manifest before it sends anything, and maps `media/<key>` to the object key `<key>`. It then reads, checks again and sends one file at a time, so the bytes put into the object are exactly the bytes whose hash was checked. It stores the SHA-256 in `x-amz-meta-sha256`. On a later run it sends `HEAD` for each object and uploads only an object whose hash or size differs; it never deletes objects. PDF files are sent as attachments, matching Sill's own media serving.

For Cloudflare R2 the variables are:

```sh
MEDIA_S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com \
MEDIA_S3_BUCKET=<bucket> \
MEDIA_S3_ACCESS_KEY_ID=<access-key-id> \
MEDIA_S3_SECRET_ACCESS_KEY=<secret-access-key> \
python3 scripts/upload-media.py content
```

`MEDIA_S3_REGION` defaults to `auto`, which R2 expects; set it to the bucket's region for another S3 service. Set `MEDIA_S3_PATH_STYLE=true` only for a local or fake server that needs path-style addresses.

Run the test suite with:

```sh
python3 scripts/upload-media.test.py
```

The tests use an in-process fake S3 server. They prove the first run uploads both fixture files, an unchanged second run uploads nothing, a changed file uploads alone, a same-size change after verification cannot alter the bytes sent, and a file that no longer matches the manifest stops the upload before any `PUT`. A fixed AWS SigV4 PUT-object reference vector checks the canonical request and signature for the encoded key `test%24file.text`. They do not use a real account.

## Go live

`.github/workflows/deploy.yml` runs on every push to `main`: it builds the production export with Sill's `main`, checks it, uploads new or changed media and deploys the export to Cloudflare Pages. Until the `CLOUDFLARE_ACCOUNT_ID` variable below exists it skips every step. The pull-request workflow (`static-export.yml`) builds and checks a preview and a production export, never deploys and uses no secrets.

To turn it on:

1. In Cloudflare, create an API token with the one permission Account, **Cloudflare Pages: Edit**, limited to your account ([guide](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)).
2. In this repository's **Settings > Secrets and variables > Actions**, add the token as the secret `CLOUDFLARE_API_TOKEN`.
3. On the same page, under **Variables**, add `SITE_URL` (the site's public address, such as `https://sill.example`) and `CLOUDFLARE_ACCOUNT_ID`. The account ID is an identifier, not a secret. `PAGES_PROJECT` names the Pages project and is `sill` when unset; the first deploy creates it.
4. Run the **deploy** workflow from the Actions tab.
5. In Cloudflare, add the address from `SITE_URL` as a custom domain on the Pages project. Without a domain, use the project's `pages.dev` address as `SITE_URL`.

The pages have no uploaded media yet. The first media file also needs a bucket, and the deploy stops before it changes the site until these exist:

1. An R2 bucket with a custom domain. Cloudflare says `r2.dev` addresses are for testing, not production ([R2 limits](https://developers.cloudflare.com/r2/platform/limits/)).
2. The variables `R2_BUCKET` (its name) and `MEDIA_PUBLIC_URL` (its domain's address).
3. An R2 API token with **Object Read & Write** on that bucket only, stored as the secrets `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` ([R2 authentication](https://developers.cloudflare.com/r2/api/tokens/)).

At the site's current size (four pages and no uploaded media), the published free-tier limits are enough. Cloudflare lists 500 builds a month, one build at a time, 20,000 files and 25 MiB a file for free Pages projects ([Pages limits](https://developers.cloudflare.com/pages/platform/limits/)). R2's free tier is 10 GB-month of standard storage, 1 million Class A operations and 10 million Class B operations a month, with free egress ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)). Recheck those pages before adding large media or frequent deploys; the limits can change.

## Preview drafts

Draft preview needs Sill's live renderer. The local run above uses live mode by default; do not set `SITE_RENDER_MODE=static` when previewing. Open an entry in the local admin, edit it, and use the editor's **Live preview** button to open the Preview pane: it renders the current draft, including edits not yet saved to the working draft, with the active theme at a `/preview/lp_...` address. Sill's [admin guide](https://github.com/sillcms/sill/blob/main/docs/guides/admin.md#live-preview) explains the bearer-link behavior and expiry.

The deployed static export has no preview route. A `/preview/...` address there is a missing path and receives the exported `404.html`.

## How this theme is built

This theme is meant to be read and copied. It shows one way to turn a finished design into a Sill theme where every
word on the page stays editable in the admin.

### From a page to components

A Sill page is a list of page sections (hero, cards, columns, comparison, call to action...). The theme never lays a
page out by hand, and it never looks at a section's anchor id to decide anything: what a section looks like and what
it says are both the editor's, in the admin.

- **The look is a section style.** Each look the design has for a section type is declared once in
  `theme/pieces/styles.ts` (key, label, description and the component that draws it), and `index.ts` exports that
  table as the theme's `sectionStyles`. Sill shows the styles for a section's type in the section's Settings, under
  **Style**, and stores the choice as `settings.style`. So "these cards are the request diagram" is a setting on the
  section, and an editor can move a look to another section or take it off.
- **The small line above a heading is the section's label.** Every Sill section has a **Label** field (`label`)
  above its heading: "Why Sill", "How it works". The pieces read it with Sill's `sectionLabel(block)` and draw it as
  the design's kicker (the Sill mark, "Sill" and the label) or, on inner pages, as the uppercase eyebrow.
  A piece that has no kicker of its own (feature grid, bento, steps beside a terminal, numbered cards, the
  call to action) draws the label as an eyebrow, left out when it only repeats the heading (`eyebrowOf` in
  `lib.ts`). Heading ids come from the section's own anchor or key (`titleIdOf`), so two sections with one style
  on a page never share an id; `render.test.ts` draws repeated styles and changed labels to check both.
- **The anchor id is only a link target.** It is the section's `id`, so the menus and the inner-page hero can link to
  it. The hero's "On this page" links are the sections below it that have both a label and an anchor id.

`singular.astro` and `page-home.astro` pass the body to `components/Sections.astro`, which walks it
(the rules are in `theme/pieces/plan.ts`, with tests in `dispatch.test.ts`):

1. A section whose style this theme declares for its type (read with Sill's `sectionStyle`) is drawn by that
   style's component. Otherwise a hero, comparison table or call to action is drawn by the theme's piece for its
   type (`pieces/shared.ts`); the home page's opening hero has its own.
2. A style may take the section after it too (`pair` in `styles.ts`), when that section has the type and style it
   names: the home page's install section ("Install card") and the call to action styled "Install call to action"
   under it are one card, with the split-flap board.
3. Anything else (a section with no style, a style the theme no longer declares, text, images) goes through Sill's
   own renderer and `sections.css`, so nothing is ever dropped. Reordering sections in the admin reorders the page.

Why the theme draws its sections itself instead of giving each style a `component` for Sill's `Section.astro`: the
design's pieces own their whole band (full-width backgrounds, the kicker inside the head), and two of them draw
two sections as one. So the styles carry the theme's own `draws` field instead of Sill's `component`; Sill still
lists them in the admin, and a theme whose looks fit inside Sill's section wrapper should use `component`, as
Sill's [page sections guide](https://github.com/sillcms/sill/blob/main/docs/guides/page-sections.md#section-styles)
shows.

### The components

Every component has a typed `Props` (most take `PieceProps` from `pieces/types.ts`: the section, the paired section,
the jump links and the entry title) and a top comment that says what it draws and which section and fields feed it.
Its CSS sits next to it in a `.css` file it imports.

| Component | Draws | Fed by |
|---|---|---|
| `SectionHead` | Kicker with the Sill mark, heading in two tones, intro | Any section's label, heading (and intro) |
| `CardTitle`, `CardLink` | A card's title (and badge), and its own link | A card's title, badge, address and link label |
| `SectionActions` | A section's buttons | The buttons of `sectionCards` and `sectionFaq` |
| `PageHero` | Inner page hero: eyebrow, h1, subheading, buttons, jump links | `sectionHero`, entry title, the labels and anchors below it |
| `Comparison` | Table on a white card, highlighted column in violet | `sectionComparison` (no style) |
| `PageCta` | Closing card of an inner page | `sectionCta` (no style) |
| `home/HomeHero`, `HeroDemo` | Violet band, heading with its italic last word, the admin and page-cache demo | The home page's opening `sectionHero` |
| `home/Ai` | White cards with links, planned work as a dashed note | `sectionCards`, style `white-cards` |
| `home/WhyIntro`, `WhyTiles`, `WhyPicture` | "Why Sill" head and note, the three bento tiles | `sectionColumns` `intro-note`, `sectionCards` `bento` |
| `home/FrontDoor`, `DoorNode` | Request diagram: public front door, private network | `sectionCards`, style `request-diagram` |
| `home/HowSteps` | Numbered accordion beside a terminal | `sectionCards`, style `steps-terminal` |
| `home/Editors`, `EditorialBoard` | Editorial board picture and three columns | `sectionCards`, style `editorial-board` |
| `home/Agents`, `AgentSession` | Night band with the agent session terminal | `sectionCta`, style `night-terminal` |
| `home/Languages` | Language tabs over the violet panel | `sectionCards`, style `language-panel` |
| `home/Modes` | Sand band with the settings and deploys shots | `sectionCards`, style `mode-shots` |
| `home/WordPress` | Violet panel with the importer's parts | `sectionCards`, style `importer-panel` |
| `home/RunSill`, `Board` | Install command, call to action, split-flap board | `sectionInstall` `install-card` + `sectionCta` `install-cta` |
| `features/FeatureGroup`, `FeatureArt` | A feature group, each card with its admin picture | `sectionCards`, style `feature-grid` |
| `features/ComingNext` | The roadmap list | `sectionCards`, style `roadmap` |
| `live-or-static/Modes`, `Switch` | The two mode cards with their lists; the numbered steps | `sectionColumns` `mode-cards` + `mode-picks`, `sectionCards` `numbered-steps` |
| `wordpress/Changes`, `Fit` | What changes; when WordPress fits better | `sectionCards` `numbered-cards`, `sectionFaq` `split-answers` |

Two rules keep the words in the admin:

- **Text comes from fields.** Headings, card titles and texts, buttons and links are read with Sill's own readers
  (`lib/sections`) and the helpers in `theme/lib.ts`. Design typography that depends on the words is derived from
  them: a heading splits into two tones after its first comma or full stop (else before "and" or "on"), and the hero sets
  its last word in italics.
- **Intros, buttons, link labels and badges are fields too.** Every cards and FAQ style draws the section's intro and
  buttons, and each card's badge and link label, or nothing where the field is empty. "New" and "Coming soon" are
  badges the editor types. A list item marked as a caveat in the admin gets the warning icon on the mode cards. A column
  has no badge field, so there the words in brackets at the end of a heading are its badge: "Live, from the cache
  (Default)".
- **Pictures are art, not copy.** The product pictures and demos use fixed sample entries and commands rather than
  page fields. Decorative previews stay hidden from screen readers or labelled as one image. The home page's working
  demos are drawn as accessible groups and their fixed sample text is part of the design, not editable copy.

The diagram stopgaps are written down where they live: the front-door diagram's "Private network"
label is component text until Sill's page sections have a field that can carry it. The features page's admin
pictures are keyed by card title until cards have a stable key.

### Styles

- The design's own variables (`--ink`, `--violet`, `--lav`...) and shared classes are in `design.css`, ported with
  their values unchanged. Component CSS uses those variables, never new colours, unless the design used a one-off.
- Every rule sits under `html[data-theme="sill-site"]` (CSS nesting), because a Sill build bundles every theme's CSS.
  Keyframes carry a `sill-` prefix for the same reason.
- No inline CSS or JavaScript in the rendered HTML: no `<style>`, no `style=`, no inline `<script>`. The site runs
  under a strict Content Security Policy, and Sill's `web/test/inline.test.ts` fails the build otherwise.
- Client JavaScript is progressive enhancement. The server draws each demo in its finished state with inert spans;
  its script swaps only the parts it wires up for same-sized buttons, so JavaScript-off pages have no dead control,
  hand cursor, hover state or pressed look. The "How it works" list needs no script at all: it is an exclusive
  `<details name>` accordion, and the terminal beside it follows the open item with `:has()`.
- Layout follows the design's own rules: flex-wrap and `auto-fit` grids, and container queries where the design has
  them (`.cache-grid` in the hero demo).
- Motion only under `prefers-reduced-motion: no-preference`: the scroll reveal, the packet on the diagram's wires
  and the split-flap board hold still otherwise. Focus rings are visible on every link and summary.
- Contrast: `tokens.test.ts` checks the theme's text pairs to WCAG AA. The dimmed half of a heading
  (`#8A84A3` on cream, 3.5:1) is only ever large text.

### Adding a demo

A demo is a small progressive enhancement, not a framework island:

1. Draw the finished state in the Astro component as ordinary HTML. Use spans where a control will appear, never a
   disabled or dead `<button>`, and reserve the control's size so hydration does not move the page.
2. Put the demo in one sibling TypeScript module (`Piece.astro` with `piece.ts`). Keep state transitions as exported
   pure functions and cover them with `bun test`; keep DOM lookup behind one `data-` attribute on the root.
3. Load the module with a processed Astro `<script>` that imports it. Astro writes an external file, so the
   `script-src 'self'` policy stays unchanged.
4. When the script runs, replace the spans with real `button type="button"` elements and add only then the control
   semantics the pattern needs (`radiogroup`/`radio` or `tablist`/`tab`/`tabpanel`), roving tabindex and arrow keys
   (`roving` in `demo-controls.ts`). Instructions such as "press Publish" also appear only then.
   Give the demo a group label and one polite live region. Hide only decorative details with `aria-hidden`, never a
   control or its ancestor.
5. State belongs in classes, data attributes and ARIA attributes, never in a `style` attribute. Hover rules go under
   `(hover: hover) and (pointer: fine)`, reduced motion shows the finished state at once, and the layout must hold
   for right-to-left text and long strings.

### Adding a piece

1. Write `components/<page>/<Piece>.astro` with `type Props = PieceProps`, a top comment and a sibling `.css` file
   scoped as above. Read the label with `sectionLabel(block)`, and put the anchor id (`anchorOf(block)`) on its
   `<section>` so links still land.
2. Declare its style in `theme/pieces/styles.ts` under the section type it reads: a key (lowercase letters, digits
   and `-`), a label and a description an editor understands, and `draws: <Piece>`.
3. In the admin, pick the style in the section's Settings and fill in its Label, then export the page
   (`scripts/content-export`).
4. Run the checks below.

## Checks

From the Sill checkout, after step 1:

```sh
cd web && bun test src/themes/sill-site && bun test test/inline.test.ts && bun run astro check && bun run build
```

From this repository:

```sh
scripts/content-check content && bash scripts/content-check.test.sh && bash scripts/run-local.test.sh && bash scripts/seed-local.test.sh && python3 scripts/page-content.test.py
```

## Licence

MIT, see [LICENSE](LICENSE). The fonts in `theme/fonts/` are under the SIL Open Font License 1.1.
