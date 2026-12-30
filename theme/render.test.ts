// Runs inside a Sill checkout after scripts/run-local.sh:
// cd web && bun test src/themes/sill-site
// Draws sections through the theme's own dispatcher (components/Sections.astro)
// with Astro's container, loaded by a Vite dev server because bun cannot
// compile .astro files itself (the same way Sill's Section.test.ts does it).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getViteConfig } from "astro/config";
import { experimental_AstroContainer } from "astro/container";
import type { AstroComponentFactory } from "astro/runtime/server/index.js";
import { createServer, type ViteDevServer } from "vite";
import type { PTBlock } from "../../lib/cms";
import { isKnownSection } from "../../lib/sections";
import type { Looks } from "./pieces/types";

let vite: ViteDevServer | undefined;
let sections: AstroComponentFactory;
let sectionStyles: Looks;
let exportedStyles: unknown;
let container: experimental_AstroContainer;
beforeAll(async () => {
  const config = await getViteConfig({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, hmr: false } })({ command: "serve", mode: "test" });
  vite = await createServer(config);
  const ready: unknown = Reflect.get(vite, Symbol.for("astro.devServerAppReady"));
  if (ready instanceof Promise) await ready;
  const loaded = await vite.ssrLoadModule("/src/themes/sill-site/components/Sections.astro");
  if (typeof loaded.default !== "function") throw new Error("Sections.astro has no default component");
  sections = loaded.default;
  const loadedStyles = await vite.ssrLoadModule("/src/themes/sill-site/pieces/styles.ts");
  sectionStyles = loadedStyles.looks;
  const loadedTheme = await vite.ssrLoadModule("/src/themes/sill-site/index.ts");
  exportedStyles = loadedTheme.sectionStyles;
  container = await experimental_AstroContainer.create();
}, 60_000);
afterAll(async () => {
  await vite?.close();
});

const card = (title: string, extra: Record<string, unknown> = {}) => ({ _key: `c-${title}`, title, text: `About ${title}`, href: "/x", ...extra });
// The request diagram draws exactly five cards; every other style draws any number.
const fiveCards = ["One", "Two", "Three", "Four", "Five"].map((title) => card(title));
const block = (type: string, style: string, key: string, fields: Record<string, unknown> = {}, settings: Record<string, unknown> = {}): PTBlock =>
  ({ _type: type, _key: key, settings: { style, ...settings }, cards: style === "request-diagram" ? fiveCards : [card("One"), card("Two")], ...fields }) as unknown as PTBlock;
const draw = (blocks: PTBlock[], isHome = false) => container.renderToString(sections, { props: { blocks, isHome, slug: "test", title: "Test" } });
const ids = (html: string) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);
const labelledBy = (html: string) => [...html.matchAll(/aria-labelledby="([^"]+)"/g)].map((m) => m[1]!);
const labelledSections = (html: string) =>
  [...html.matchAll(/<section\b[^>]*aria-labelledby="([^"]+)"[^>]*>/g)].flatMap((m) => (typeof m[1] === "string" ? [{ ref: m[1], at: m.index }] : []));

const registryStyles = () => Object.entries(sectionStyles).flatMap(([type, styles]) => (styles ?? []).map((style) => ({ type, ...style })));

describe("the theme's section styles", () => {
  const declared = (type: string, key: string) => registryStyles().some((style) => style.type === type && style.key === key);

  test("every key is valid and unique per type, with a label and a description", () => {
    const styles = registryStyles();
    expect(styles.length).toBeGreaterThan(0);
    for (const style of styles) {
      expect(isKnownSection(style.type)).toBe(true);
      expect(style.key).toMatch(/^[a-z0-9-]{1,40}$/);
      expect(styles.filter((other) => other.type === style.type && other.key === style.key)).toHaveLength(1);
      expect(style.label.trim()).not.toBe("");
      expect(style.description.trim()).not.toBe("");
    }
  });

  test("a pair names a declared style, and a style without a piece is some style's pair", () => {
    const styles = registryStyles();
    for (const style of styles) {
      if (style.pair) expect(declared(style.pair.type, style.pair.style)).toBe(true);
      if (!style.draws) expect(styles.some((lead) => lead.pair?.type === style.type && lead.pair.style === style.key)).toBe(true);
    }
  });

  test("the theme module offers this registry to the admin", () => {
    expect(exportedStyles).toBe(sectionStyles);
  });

  // In CI the website is checked out with Sill inside it, so the mounted copy
  // finds content/ five levels up; a local mount beside the website skips this.
  test("every style the content uses is declared for its section's type", () => {
    const content = join(import.meta.dir, "../../../../../content/entries.jsonl");
    if (!existsSync(content)) return;
    for (const line of readFileSync(content, "utf8").trim().split("\n")) {
      for (const block of JSON.parse(line).body ?? []) {
        const style = block.settings?.style;
        if (typeof style === "string") expect(`${block._type} ${style} ${declared(block._type, style)}`).toBe(`${block._type} ${style} true`);
      }
    }
  });
});

// Every style of the sectionCards type that draws a heading, with the fields it needs.
const withHeading = ["white-cards", "request-diagram", "editorial-board", "language-panel", "mode-shots", "importer-panel", "feature-grid", "roadmap", "numbered-steps", "bento", "steps-terminal", "numbered-cards"];

describe("two sections with the same style on one page", () => {
  for (const style of withHeading) {
    test(`${style}: distinct heading ids, each aria-labelledby points at its own`, async () => {
      const a = block("sectionCards", style, "ka", { heading: "First heading" });
      const b = block("sectionCards", style, "kb", { heading: "Second heading" });
      const html = await draw([a, b]);
      const all = ids(html);
      expect(new Set(all).size).toBe(all.length);
      const refs = labelledBy(html);
      for (const ref of refs) expect(all.filter((id) => id === ref)).toHaveLength(1);
      // Each heading is named by its own section.
      for (const heading of ["First heading", "Second heading"]) {
        const at = html.indexOf(heading);
        expect(at).toBeGreaterThan(-1);
      }
      if (style !== "numbered-cards") {
        expect(new Set(refs).size).toBe(refs.length);
        const sections = labelledSections(html);
        expect(sections).toHaveLength(2);
        sections.forEach((section, i) => {
          const end = sections[i + 1]?.at ?? html.length;
          const heading = /<h[1-6]\b[^>]*\sid="([^"]+)"/.exec(html.slice(section.at, end));
          if (!heading) throw new Error(`${style}: no heading after ${section.ref}`);
          expect(heading[1]).toBe(section.ref);
        });
      }
    });
  }

  test("with anchor ids too", async () => {
    const html = await draw([
      block("sectionCards", "white-cards", "ka", { heading: "First heading" }, { anchorId: "one" }),
      block("sectionCards", "white-cards", "kb", { heading: "Second heading" }, { anchorId: "two" }),
    ]);
    expect(labelledBy(html).sort()).toEqual(["one-title", "two-title"]);
  });

  test("the night band and the install card too", async () => {
    const html = await draw([
      { _type: "sectionCta", _key: "n1", heading: "Band one", text: "x", settings: { style: "night-terminal" } } as unknown as PTBlock,
      { _type: "sectionCta", _key: "n2", heading: "Band two", text: "x", settings: { style: "night-terminal" } } as unknown as PTBlock,
      { _type: "sectionInstall", _key: "i1", heading: "Run one", settings: { style: "install-card" } } as unknown as PTBlock,
      { _type: "sectionInstall", _key: "i2", heading: "Run two", settings: { style: "install-card" } } as unknown as PTBlock,
    ]);
    const all = ids(html);
    expect(new Set(all).size).toBe(all.length);
    const refs = labelledBy(html);
    expect(new Set(refs).size).toBe(refs.length);
    for (const ref of refs) expect(all).toContain(ref);
  });
});

describe("a section's label is drawn by every style that has a heading", () => {
  for (const style of withHeading) {
    test(`${style}: the label shows, and changing it changes the page`, async () => {
      const make = (label: string) => block("sectionCards", style, "k1", { heading: "The heading", label });
      const first = await draw([make("Alpha label")]);
      const second = await draw([make("Beta label")]);
      expect(first).toContain("Alpha label");
      expect(first).not.toContain("Beta label");
      expect(second).toContain("Beta label");
      expect(second).not.toContain("Alpha label");
      // No jump link was involved: the section has no anchor id and the page no hero.
      expect(first).not.toContain("On this page");
    });
  }

  // Styles drawn with SectionHead already set the label as the kicker over the
  // heading. These four have no kicker, so the label is an eyebrow of its own.
  // It is left out only when the heading already shows the same words as
  // visible text (feature-grid); where the heading is visually hidden or only
  // an aria-label, the label is the one visible title and is always drawn.
  const eyebrows = (html: string) => [...html.matchAll(/<p class="eyebrow-caps[^"]*"[^>]*>([^<]*)<\/p>/g)].map((m) => m[1]!);
  test("feature-grid: a label that repeats the visible heading is not drawn as a second line", async () => {
    const html = await draw([block("sectionCards", "feature-grid", "k1", { heading: "How it works", label: "How it works" })]);
    expect(eyebrows(html)).toEqual([]);
    expect(html).toMatch(/<h2 class="fgroup-title"[^>]*>How it works<\/h2>/);
  });
  for (const style of ["bento", "steps-terminal", "numbered-cards"]) {
    test(`${style}: a label equal to the hidden heading is still shown, once`, async () => {
      const html = await draw([block("sectionCards", style, "k1", { heading: "How it works", label: "How it works" })]);
      expect(eyebrows(html)).toEqual(["How it works"]);
    });
  }
  test("feature-grid without a heading: the label still shows", async () => {
    const make = (label: string) => block("sectionCards", "feature-grid", "k1", { label });
    const first = await draw([make("Publishing")]);
    expect(first).toContain("About One");
    expect(eyebrows(first)).toEqual(["Publishing"]);
    expect(eyebrows(await draw([make("Delivery")]))).toEqual(["Delivery"]);
    expect(eyebrows(await draw([make("")]))).toEqual([]);
  });

  test("a call to action's label shows", async () => {
    const make = (label: string) => ({ _type: "sectionCta", _key: "c1", heading: "Try it", label, text: "x", settings: {} }) as unknown as PTBlock;
    const html = await draw([make("Alpha label")]);
    expect(html).toContain("Alpha label");
    expect(await draw([make("Beta label")])).not.toContain("Alpha label");
  });

  test("the two-modes section is named by its label", async () => {
    const make = (label: string) => ({ _type: "sectionColumns", _key: "m1", label, settings: { style: "mode-cards" }, columns: [] }) as unknown as PTBlock;
    expect(await draw([make("Alpha label")])).toContain('aria-label="Alpha label"');
    expect(await draw([make("")])).toContain('aria-label="The two modes"');
  });
});

describe("the hero's jump links", () => {
  const hero = { _type: "sectionHero", _key: "h1", heading: "Side by side", settings: {} } as unknown as PTBlock;
  const eyebrows = (html: string) => [...html.matchAll(/<p class="eyebrow-caps[^"]*"[^>]*>([^<]*)<\/p>/g)].map((m) => m[1]!);
  const jumps = (html: string) => [...html.matchAll(/<a class="btn btn-ghost page-hero-jump" href="#([^"]+)">([^<]*)<\/a>/g)].map((m) => [m[1]!, m[2]!]);

  test("a section with no label and a heading gets a jump link with the heading's text", async () => {
    const section = block("sectionCards", "white-cards", "k1", { heading: "Plain heading" }, { anchorId: "plain" });
    expect(jumps(await draw([hero, section]))).toEqual([["plain", "Plain heading"]]);
  });

  test("a call to action with no label gets no jump link from its heading", async () => {
    const cta = { _type: "sectionCta", _key: "c1", heading: "Try it", text: "x", settings: { anchorId: "next" } } as unknown as PTBlock;
    expect(jumps(await draw([hero, cta]))).toEqual([]);
  });

  test("a label wins over the heading", async () => {
    const section = block("sectionCards", "white-cards", "k1", { heading: "Plain heading", label: "Short name" }, { anchorId: "plain" });
    expect(jumps(await draw([hero, section]))).toEqual([["plain", "Short name"]]);
  });

  test("Sill and WordPress: no visible \"What changes\" label, but the jump link keeps its text", async () => {
    const changes = block("sectionCards", "numbered-cards", "k1", { heading: "What changes" }, { anchorId: "wp-changes" });
    const html = await draw([hero, changes]);
    // The only eyebrow is the hero's page title; the section draws none.
    expect(eyebrows(html)).toEqual(["Test"]);
    expect(html).toContain('aria-label="What changes"');
    expect(html.match(/What changes/g)).toHaveLength(2); // the aria-label and the jump link
    expect(jumps(html)).toEqual([["wp-changes", "What changes"]]);
  });
});

describe("design pieces with edge-case content", () => {
  const textBlock = (value: string, extra: Record<string, unknown> = {}): PTBlock =>
    ({ _type: "block", style: "normal", children: [{ _type: "span", text: value }], markDefs: [], ...extra });
  const columns = (key: string, style: string, columns: PTBlock[][]): PTBlock =>
    ({ _type: "sectionColumns", _key: key, settings: { style }, columns: columns.map((blocks) => ({ blocks })) });

  test("a closing paragraph after a mode list stays after the list", async () => {
    const mode = columns("m1", "mode-cards", [
      [textBlock("Live", { style: "h3" }), textBlock("The lead."), textBlock("A list item", { listItem: "bullet" }), textBlock("The closing line.")],
      [textBlock("Static", { style: "h3" }), textBlock("The lead."), textBlock("Another item", { listItem: "bullet" })],
    ]);
    const pick = columns("m2", "mode-picks", [
      [textBlock("Pick live", { style: "h3" }), textBlock("Pick lead."), textBlock("Pick live item", { listItem: "bullet" })],
      [textBlock("Pick static", { style: "h3" }), textBlock("Pick lead."), textBlock("Pick static item", { listItem: "bullet" })],
    ]);
    const html = await draw([mode, pick]);
    expect(html).toContain("A list item");
    expect(html).toContain("The closing line.");
    expect(html).toContain("Pick live item");
    expect(html.indexOf("The closing line.")).toBeGreaterThan(html.indexOf("A list item"));
  });

  // Each kind of mark on its own: one marked item sends the whole section to
  // Sill's renderer, so two in one render would hide a kind that is not seen.
  const link = { children: [{ _type: "span", text: "the docs", marks: ["link1"] }], markDefs: [{ _key: "link1", _type: "link", href: "/docs/" }] };
  const bold = { children: [{ _type: "span", text: "important", marks: ["strong"] }] };
  for (const [kind, marked, drawn] of [["a link", link, '<a href="/docs/">the docs</a>'], ["bold text", bold, "<strong>important</strong>"]] as const) {
    test(`a mode list item with ${kind} keeps it through Sill's renderer`, async () => {
      const mode = columns("m1", "mode-cards", [
        [textBlock("Live", { style: "h3" }), textBlock("The lead."), textBlock("", { listItem: "bullet", ...marked })],
        [textBlock("Static", { style: "h3" }), textBlock("The lead."), textBlock("Plain item", { listItem: "bullet" })],
      ]);
      const pick = columns("m2", "mode-picks", [
        [textBlock("Pick live", { style: "h3" }), textBlock("Pick live item", { listItem: "bullet" })],
        [textBlock("Pick static", { style: "h3" }), textBlock("Pick static item", { listItem: "bullet" })],
      ]);
      const html = await draw([mode, pick]);
      expect(html).toContain(drawn);
      expect(html).toContain("Pick live item");
    });
  }

  test("an inner hero whose anchor is page-title keeps the section and h1 ids distinct", async () => {
    const hero: PTBlock = { _type: "sectionHero", _key: "h1", heading: "Heading", settings: { anchorId: "page-title" } };
    const html = await draw([hero]);
    const all = ids(html);
    expect(new Set(all).size).toBe(all.length);
    for (const ref of labelledBy(html)) expect(all.filter((id) => id === ref)).toHaveLength(1);
  });

  test("a home hero whose anchor is hero-title keeps the section and h1 ids distinct", async () => {
    const hero: PTBlock = { _type: "sectionHero", _key: "h1", heading: "Heading", settings: { anchorId: "hero-title" } };
    const html = await draw([hero], true);
    const all = ids(html);
    expect(new Set(all).size).toBe(all.length);
    for (const ref of labelledBy(html)) expect(all.filter((id) => id === ref)).toHaveLength(1);
  });


  test("an inner hero heading id never uses another section's anchor", async () => {
    const hero: PTBlock = { _type: "sectionHero", _key: "h1", heading: "Heading", settings: {} };
    const section = block("sectionCards", "white-cards", "k1", { heading: "Below" }, { anchorId: "page-title" });
    const html = await draw([hero, section]);
    const all = ids(html);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toContain("page-title");
    for (const ref of labelledBy(html)) expect(all.filter((id) => id === ref)).toHaveLength(1);
  });

  test("a home hero heading id never uses another section's anchor", async () => {
    const hero: PTBlock = { _type: "sectionHero", _key: "h1", heading: "Heading", settings: {} };
    const section = block("sectionCards", "white-cards", "k1", { heading: "Below" }, { anchorId: "hero-title" });
    const html = await draw([hero, section], true);
    const all = ids(html);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toContain("hero-title");
    for (const ref of labelledBy(html)) expect(all.filter((id) => id === ref)).toHaveLength(1);
  });
});

// Intros, buttons, link labels and badges are fields of the section and its
// cards: each style draws what the editor wrote and adds no words of its own.
describe("a cards section's intro, buttons, link labels and badges", () => {
  const fields = { heading: "The heading", intro: "The intro.", buttons: [{ text: "The button", href: "/go/" }] };
  const cards = [card("One", { href: "/one/" }), card("Two", { linkLabel: "Go to two", href: "/two/" }), card("Three", { badge: "Planned", href: "" })];
  for (const style of withHeading) {
    test(`${style}: all of them show, and only what is set`, async () => {
      const html = await draw([block("sectionCards", style, "k1", { ...fields, cards: style === "request-diagram" ? [...cards, card("Four"), card("Five")] : cards })]);
      expect(html).toContain("The intro.");
      expect(html).toMatch(/<a class="btn [^"]*" href="\/go\/"[^>]*>The button<\/a>/);
      expect(html).toMatch(/href="\/two\/"[^>]*>Go to two /);
      expect(html).toContain('href="/one/"');
      expect(html.match(/Planned/g)).toHaveLength(1);
      expect(html).not.toMatch(/Read more|Coming soon|>New</);
      const bare = await draw([block("sectionCards", style, "k1", { heading: "The heading", cards: (style === "request-diagram" ? fiveCards : fiveCards.slice(0, 2)).map((c) => ({ ...c, href: "" })) })]);
      expect(bare).not.toMatch(/section-actions|shead-intro|fgroup-intro|fnext-intro|card-badge|fcard-new|fnext-badge/);
    });
  }

  test("the FAQ list shows the section's intro and button, and an item's own badge", async () => {
    const answer = [{ _type: "block", style: "normal", markDefs: [], children: [{ _type: "span", text: "An answer." }] }];
    // The empty first item is dropped, so the badge must follow the stored place.
    const items = [{ question: "", answer }, { question: "First", answer }, { question: "Second", answer, badge: "Planned" }];
    const html = await draw([{ _type: "sectionFaq", _key: "f1", settings: { style: "split-answers" }, ...fields, items } as unknown as PTBlock]);
    expect(html).toContain("The intro.");
    expect(html).toContain(">The button</a>");
    expect(html).toMatch(/First<\/h3>/);
    expect(html).toMatch(/Second <span class="split-badge">Planned<\/span><\/h3>/);
  });

  test("the page hero's label is its eyebrow, else the page title", async () => {
    const hero = (label: string) => ({ _type: "sectionHero", _key: "h1", heading: "Heading", label, settings: {} }) as unknown as PTBlock;
    expect(await draw([hero("Coming from elsewhere")])).toMatch(/<p class="eyebrow-caps fade">Coming from elsewhere<\/p>/);
    expect(await draw([hero("")])).toMatch(/<p class="eyebrow-caps fade">Test<\/p>/);
  });
});

describe("the request diagram", () => {
  const diagram = (cards: unknown[]) => draw([block("sectionCards", "request-diagram", "k1", { heading: "The heading", cards }, { anchorId: "how" })]);

  test("five cards are drawn as the diagram: visitor, public service, three private ones", async () => {
    const html = await diagram(fiveCards);
    const [open, inside] = html.split("Private network");
    expect(open).toMatch(/door-icon-visitor[\s\S]*About One[\s\S]*door-icon-front[\s\S]*About Two/);
    expect(inside).toMatch(/About Three[\s\S]*About Four[\s\S]*About Five/);
  });

  for (const count of [1, 4, 6]) {
    test(`${count} cards are plain cards: none is called the visitor or public, and none is lost`, async () => {
      const titles = ["Go front door", "Astro renderer", "Go API", "PostgreSQL", "Media", "Search"].slice(0, count);
      const html = await diagram(titles.map((title) => card(title)));
      expect(html).not.toMatch(/door-icon|Private network/);
      expect(html).toContain('id="how"');
      expect(html).toContain("The heading");
      for (const title of titles) expect(html).toContain(`About ${title}`);
    });
  }
});

describe("the mode cards", () => {
  const line = (value: string, extra: Record<string, unknown> = {}) => ({ _type: "block", style: "normal", children: [{ _type: "span", text: value }], markDefs: [], ...extra });
  const modes = {
    _type: "sectionColumns", _key: "m1", settings: { style: "mode-cards" }, columns: [
      { blocks: [line("Live (Default)", { style: "h3" }), line("A strength", { listItem: "bullet", itemKind: "check" }), line("A drawback", { listItem: "bullet", itemKind: "caveat" })] },
      { blocks: [line("Static", { style: "h3" }), line("A plain item", { listItem: "bullet" })] },
    ],
  } as unknown as PTBlock;

  test("a \"When to pick\" column with no mode above it is still drawn", async () => {
    const picks = (count: number) => ({
      _type: "sectionColumns", _key: "m2", settings: { style: "mode-picks" },
      columns: Array.from({ length: count }, (_, i) => ({ blocks: [line(`Pick ${i + 1}`, { style: "h3" }), line(`Reason ${i + 1}`, { listItem: "bullet" })] })),
    }) as unknown as PTBlock;
    const html = await draw([modes, picks(3)]);
    for (const text of ["A strength", "A plain item", "Reason 1", "Reason 2", "Pick 3", "Reason 3"]) expect(html).toContain(text);
    for (const count of [1, 2]) expect((await draw([modes, picks(count)])).match(/class="mode-pick"/g)).toHaveLength(count);
  });

  test("a caveat gets a warning icon and is announced; other items get a check", async () => {
    const html = await draw([modes]);
    expect(html.match(/mode-icon-caveat/g)).toHaveLength(1);
    expect(html).toMatch(/mode-icon-caveat[\s\S]*?<circle[\s\S]*?Caveat: <\/span>A drawback/);
    expect(html.match(/M20 6 9 17l-5-5/g)).toHaveLength(2);
  });

  test("words in brackets at the end of a mode's heading are its badge", async () => {
    const html = await draw([modes]);
    expect(html).toMatch(/<h2 class="mode-title">Live<\/h2>\s*<span class="card-badge">Default<\/span>/);
    expect(html.match(/card-badge/g)).toHaveLength(1);
  });
});


describe("home demos are progressive enhancements", () => {
  const noDeadControls = (html: string) => {
    expect(html).not.toMatch(/<button\b/);
    expect(html).not.toMatch(/role="(?:radio|radiogroup|tab|tablist|tabpanel)"/);
    expect(html).not.toMatch(/\stabindex="/);
  };

  test("the hero server HTML is today's finished publish and has no dead control", async () => {
    const html = await draw([{ _type: "sectionHero", _key: "h1", heading: "Side by side", settings: {} } as unknown as PTBlock], true);
    expect(html).toContain('data-hero-publish');
    // Instructions nobody can follow without the script stay out of the text.
    const words = html.replace(/<[^>]*>/g, " ");
    expect(words).toContain("One publish, and only its pages refresh.");
    expect(words).not.toMatch(/Try it|press Publish|Pick one/);
    expect(html).toContain('data-hero-entry="e41"');
    expect(html).toContain('data-status="Published"');
    expect(html).toContain('data-page="/en/release-notes-december" data-state="purged"');
    expect(html).toContain('<strong class="demo-count-n" data-hero-kept>9</strong>');
    expect(html.match(/data-node="\d" data-on="true"/g)).toHaveLength(4);
    noDeadControls(html);
  });

  test("the editorial board server HTML is in review and has no dead control", async () => {
    const html = await draw([block("sectionCards", "editorial-board", "ed1", { heading: "For editors" })]);
    expect(html).toContain('data-board-action="approve"');
    expect(html).toContain('data-board-action="undo"');
    expect(html).toContain('data-board-review-count>2</span>');
    expect(html).toContain('data-board-published-count>1</span>');
    expect(html).toContain('data-board-review-slot data-from="right" data-open="true"');
    expect(html).toContain('data-board-published-slot data-from="left" data-open="false" aria-hidden="true"');
    noDeadControls(html);
  });

  test("the agent server HTML is the finished contributor session and has no dead control", async () => {
    const html = await draw([{ _type: "sectionCta", _key: "a1", heading: "Agents", text: "x", settings: { style: "night-terminal" } } as unknown as PTBlock]);
    expect(html).toContain('data-agent-role="contributor"');
    expect(html).toContain('data-agent-role="editor"');
    expect(html).toContain('403 · contributors can’t publish');
    expect(html).toContain('submit_entry_for_review');
    expect(html).toContain('data-agent-reply="contributor" data-vis="true"');
    noDeadControls(html);
  });

  test("the language server HTML selects English and has no dead tab", async () => {
    const html = await draw([block("sectionCards", "language-panel", "l1", { heading: "Languages" })]);
    expect(html).toContain('data-language-tab="0"');
    expect(html).toContain('Release notes, December');
    expect(html).toContain('Notes de version, décembre');
    expect(html).toContain('hidden="until-found"');
    noDeadControls(html);
  });

  test("the install server HTML keeps the command selectable and has no dead copy control", async () => {
    const install = { _type: "sectionInstall", _key: "i1", heading: "Run Sill", commands: [{ label: "Run it locally", command: "docker compose --profile app up -d --build" }], settings: { style: "install-card" } } as unknown as PTBlock;
    const html = await draw([install]);
    expect(html).toContain('data-command-text>docker compose --profile app up -d --build</span>');
    expect(html).toContain('data-copy-button');
    noDeadControls(html);
  });
});

test("the page frame links the tab icon as external SVG and ICO files that exist", async () => {
  if (!vite) throw new Error("the dev server did not start");
  const loaded = await vite.ssrLoadModule("/src/themes/sill-site/TabIcon.astro");
  if (typeof loaded.default !== "function") throw new Error("TabIcon.astro has no default component");
  const html = await container.renderToString(loaded.default);
  const icons = [...html.matchAll(/<link rel="icon" href="([^"]+)"([^>]*)>/g)].map((m) => ({ href: m[1] ?? "", rest: m[2] ?? "" }));
  expect(icons).toHaveLength(2);
  expect(icons[0]?.href).toMatch(/\.ico(\?|$)/);
  expect(icons[0]?.rest).toContain('sizes="32x32"');
  expect(icons[1]?.href).toMatch(/\.svg(\?|$)/);
  expect(icons[1]?.rest).toContain('type="image/svg+xml"');
  expect(readFileSync(join(import.meta.dir, "Layout.astro"), "utf8")).toContain("<TabIcon />");
  // The ICO directory: type 1, then per image its size and where its data lies.
  const ico = readFileSync(join(import.meta.dir, "icons/favicon.ico"));
  expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 2]);
  expect([ico[6], ico[7], ico[22], ico[23]]).toEqual([16, 16, 32, 32]);
  for (const entry of [6, 22]) {
    const size = ico.readUInt32LE(entry + 8);
    expect(size).toBeGreaterThan(0);
    expect(ico.readUInt32LE(entry + 12)).toBeGreaterThanOrEqual(6 + 2 * 16);
    expect(ico.readUInt32LE(entry + 12) + size).toBeLessThanOrEqual(ico.length);
  }
});
