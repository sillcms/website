# Sill website

The Sill marketing site, built with [Sill](https://github.com/sillcms/sill): its theme, content export and deploy.

Sill is in early access. This repository holds the site's theme and its pages, as a Sill content export; the deploy comes later.

## What is here

| Path | What it is |
|---|---|
| `theme/` | The `sill-site` theme, laid out like Sill's bundled themes (`web/src/themes/starter`) |
| `theme/Layout.astro`, `layout.css` | The page frame: fonts, header with the `main` menu, footer with the `footer` menu and the footer text global, buttons |
| `theme/singular.astro`, `page-home.astro` | Pages and posts, and the home page (slug `home`); both hand the body to `components/Sections.astro` |
| `theme/pieces/`, `components/` | Which component draws which page section, and one Astro component per design piece; see [How this theme is built](#how-this-theme-is-built) |
| `theme/design.css` | The design's own variables and shared pieces (buttons, badges, demo widgets, bento tiles, scroll reveal) |
| `theme/sections.css` | The look of Sill's own section renderer, for any section no design piece draws (FAQ, quote, logos and the rest) |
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

## How this theme is built

This theme is meant to be read and copied. It shows one way to turn a finished design into a Sill theme where every
word on the page stays editable in the admin.

### From a page to components

A Sill page is a list of page sections (hero, cards, columns, comparison, call to action...). The theme never lays a
page out by hand. `singular.astro` and `page-home.astro` pass the body to `components/Sections.astro`, which walks it:

1. Each section is matched to a design piece by its **anchor id** (the section's Settings, Anchor in the admin), then
   by its **type**. The table is `theme/pieces/`: `home.ts`, `features.ts`, `live-or-static.ts`, `wordpress.ts` by
   anchor, and `shared.ts` by type (any hero, comparison table or call to action).
2. A matched section is drawn by its component. A piece may take the section after it too (`pair` in the registry):
   the home page's install section and the call to action under it are one card, with the split-flap board.
3. Anything without a match (a section an editor adds, text, images) goes through Sill's own renderer and
   `sections.css`, so nothing is ever dropped. Reordering sections in the admin reorders the page.

Anchor ids double as the page's jump links: the inner-page hero lists every section that has a kicker.

### The components

Every component has a typed `Props` (most take `PieceProps` from `pieces/types.ts`: the section, the paired section,
the jump links and the entry title) and a top comment that says what it draws and which section and fields feed it.
Its CSS sits next to it in a `.css` file it imports.

| Component | Draws | Fed by |
|---|---|---|
| `SectionHead` | Kicker with the Sill mark, heading in two tones, intro | Any section's heading (and intro), kicker by anchor |
| `PageHero` | Inner page hero: eyebrow, h1, subheading, buttons, jump links | `sectionHero`, entry title, anchors below it |
| `Comparison` | Table on a white card, highlighted column in violet | `sectionComparison` |
| `PageCta` | Closing card of an inner page | `sectionCta` |
| `home/HomeHero`, `HeroDemo` | Violet band, heading with its italic last word, the admin and page-cache demo | `sectionHero` |
| `home/Ai` | White cards with links, a dashed "Coming soon" note | `sectionCards` (`ai`) |
| `home/WhyIntro`, `WhyTiles`, `WhyPicture` | "Why Sill" head and note, the three bento tiles | `sectionColumns` (`why`), `sectionCards` (`why-tiles`) |
| `home/FrontDoor`, `DoorNode` | Request diagram: public front door, private network | `sectionCards` (`how`) |
| `home/HowSteps` | Numbered accordion beside a terminal | `sectionCards` (`how-steps`) |
| `home/Editors`, `EditorialBoard` | Editorial board picture and three columns | `sectionCards` (`editors`) |
| `home/Agents`, `AgentSession` | Night band with the agent session terminal | `sectionCta` (`agents`) |
| `home/Languages` | Language tabs over the violet panel | `sectionCards` (`languages`) |
| `home/Modes` | Sand band with the settings and deploys shots | `sectionCards` (`live-or-static`) |
| `home/WordPress` | Violet panel with the importer's parts | `sectionCards` (`wordpress`) |
| `home/RunSill`, `Board` | Install command, call to action, split-flap board | `sectionInstall` (`run`) + `sectionCta` (`early-access`) |
| `features/FeatureGroup`, `FeatureArt` | A feature group, each card with its admin picture | `sectionCards` (`g-*`) |
| `features/ComingNext` | The roadmap list | `sectionCards` (`f-next`) + `sectionCta` (`f-next-cta`) |
| `live-or-static/Modes`, `Switch` | The two mode cards with their lists; the numbered steps | `sectionColumns` (`los-modes` + `los-pick`), `sectionCards` (`los-switch`) |
| `wordpress/Changes`, `Fit` | What changes; when WordPress fits better | `sectionCards` (`wp-changes`), `sectionFaq` (`wp-fit`) |

Two rules keep the words in the admin:

- **Text comes from fields.** Headings, card titles and texts, buttons and links are read with Sill's own readers
  (`lib/sections`) and the helpers in `theme/lib.ts`. Design typography that depends on the words is derived from
  them: a heading splits into two tones after its first comma or full stop, the hero sets its last word in italics, and
  a card titled "Coming soon: ..." becomes the dashed note.
- **Pictures are art, not copy.** The product pictures (the hero demo, terminals, the editorial board, feature
  previews) are the design's markup drawn as static HTML. They are hidden from screen readers or labelled as one
  image, and nothing in them is a control.

Two stopgaps are written down where they live: section kickers are in `theme/kickers.ts` because sections have no
eyebrow field yet, and the front-door diagram names its visitor box. Both go away when Sill sections gain the fields.

### Styles

- The design's own variables (`--ink`, `--violet`, `--lav`...) and shared classes are in `design.css`, ported with
  their values unchanged. Component CSS uses those variables, never new colours, unless the design used a one-off.
- Every rule sits under `html[data-theme="sill-site"]` (CSS nesting), because a Sill build bundles every theme's CSS.
  Keyframes carry a `sill-` prefix for the same reason.
- No inline CSS or JavaScript: no `<style>`, no `style=`, no `<script>`. The site runs under a strict Content
  Security Policy, and Sill's `web/test/inline.test.ts` fails the build otherwise.
- No client JavaScript. The "How it works" list is an exclusive `<details name>` accordion, and the terminal beside
  it follows the open item with `:has()`. The design's live demos (publish, approve, role switch, language tabs) are
  shown in one state.
- Layout follows the design's own rules: flex-wrap and `auto-fit` grids, and container queries where the design has
  them (`.cache-grid` in the hero demo).
- Motion only under `prefers-reduced-motion: no-preference`: the scroll reveal, the packet on the diagram's wires
  and the split-flap board hold still otherwise. Focus rings are visible on every link and summary.
- Contrast: `tokens.test.ts` checks the theme's text pairs to WCAG AA. The dimmed half of a heading
  (`#8A84A3` on cream, 3.5:1) is only ever large text.

### Adding a piece

1. Give the section an anchor id in the admin, and export the page (`scripts/content-export`).
2. Write `components/<page>/<Piece>.astro` with `type Props = PieceProps`, a top comment and a sibling `.css` file
   scoped as above.
3. Register it in `theme/pieces/<page>.ts` under the anchor id (and its kicker in `kickers.ts`, if it has one).
4. Run the checks below.

## Checks

From the Sill checkout, after step 1:

```sh
cd web && bun test src/themes/sill-site && bun test test/inline.test.ts && bun run astro check && bun run build
```

From this repository:

```sh
scripts/content-check content && bash scripts/content-check.test.sh && bash scripts/run-local.test.sh
```

## Licence

MIT, see [LICENSE](LICENSE). The fonts in `theme/fonts/` are under the SIL Open Font License 1.1.
