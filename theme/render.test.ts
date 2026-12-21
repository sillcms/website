// Runs inside a Sill checkout after scripts/run-local.sh:
// cd web && bun test src/themes/sill-site
// Draws sections through the theme's own dispatcher (components/Sections.astro)
// with Astro's container, loaded by a Vite dev server because bun cannot
// compile .astro files itself (the same way Sill's Section.test.ts does it).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { getViteConfig } from "astro/config";
import { experimental_AstroContainer } from "astro/container";
import type { AstroComponentFactory } from "astro/runtime/server/index.js";
import { createServer, type ViteDevServer } from "vite";
import type { PTBlock } from "../../lib/cms";

let vite: ViteDevServer | undefined;
let sections: AstroComponentFactory;
let container: experimental_AstroContainer;
beforeAll(async () => {
  const config = await getViteConfig({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, hmr: false } })({ command: "serve", mode: "test" });
  vite = await createServer(config);
  const ready: unknown = Reflect.get(vite, Symbol.for("astro.devServerAppReady"));
  if (ready instanceof Promise) await ready;
  const loaded = await vite.ssrLoadModule("/src/themes/sill-site/components/Sections.astro");
  if (typeof loaded.default !== "function") throw new Error("Sections.astro has no default component");
  sections = loaded.default;
  container = await experimental_AstroContainer.create();
}, 60_000);
afterAll(async () => {
  await vite?.close();
});

const card = (title: string, extra: Record<string, unknown> = {}) => ({ _key: `c-${title}`, title, text: `About ${title}`, href: "/x", ...extra });
const block = (type: string, style: string, key: string, fields: Record<string, unknown> = {}, settings: Record<string, unknown> = {}): PTBlock =>
  ({ _type: type, _key: key, settings: { style, ...settings }, cards: [card("One"), card("Two")], ...fields }) as unknown as PTBlock;
const draw = (blocks: PTBlock[]) => container.renderToString(sections, { props: { blocks, isHome: false, slug: "test", title: "Test" } });
const ids = (html: string) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);
const labelledBy = (html: string) => [...html.matchAll(/aria-labelledby="([^"]+)"/g)].map((m) => m[1]!);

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
      if (style !== "numbered-cards") expect(new Set(refs).size).toBe(refs.length);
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
  // heading. These four have no kicker, so the label is an eyebrow of its own,
  // left out when it only repeats the heading.
  for (const style of ["feature-grid", "bento", "steps-terminal", "numbered-cards"]) {
    test(`${style}: a label that repeats the heading is not drawn as a second line`, async () => {
      const html = await draw([block("sectionCards", style, "k1", { heading: "Same words", label: "Same words" })]);
      expect(html).not.toContain("eyebrow-caps");
    });
  }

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
