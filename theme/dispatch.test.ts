// Runs inside a Sill checkout after scripts/run-local.sh:
// cd web && bun test src/themes/sill-site
// The dispatcher's rules (pieces/plan.ts), run on a registry of stand-in
// pieces so no component has to load.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PTBlock } from "../../lib/cms";
import { opensWithHero } from "./lib";
import { choosePiece, planRuns, type Registry } from "./pieces/plan";
import type { Draw } from "./pieces/types";

const dir = import.meta.dir;
const src = (file: string) => readFileSync(join(dir, file), "utf8");

const stub = (): Draw => () => null;
const cards = stub();
const install = stub();
const pageHero = stub();
const pageCta = stub();
const homeHero = stub();
const registry: Registry = {
  looks: {
    sectionCards: [{ key: "white-cards", label: "White cards", description: "", draws: cards }],
    sectionInstall: [{ key: "install-card", label: "Install card", description: "", draws: install, pair: { type: "sectionCta", style: "install-cta" } }],
    sectionCta: [{ key: "install-cta", label: "Install call to action", description: "" }],
  },
  byType: { sectionHero: pageHero, sectionCta: pageCta },
  homeHero,
};

const section = (type: string, style = "", extra: Record<string, unknown> = {}): PTBlock =>
  ({ _type: type, _key: `${type}-${style}`, settings: style ? { style } : {}, ...extra }) as PTBlock;
const hidden = (type: string): PTBlock => ({ ...section(type), settings: { hidden: true } }) as PTBlock;
const heroes = (runs: ReturnType<typeof planRuns>) =>
  runs.filter((r) => r.kind === "piece" && (r.draw === homeHero || r.draw === pageHero));

describe("dispatcher", () => {
  test("a section with a style the theme declares for its type uses that style's piece", () => {
    expect(choosePiece(registry, section("sectionCards", "white-cards"), true, false)).toBe(cards);
  });

  test("a style declared for another type falls back to Sill's renderer", () => {
    expect(choosePiece(registry, section("sectionFaq", "white-cards"), true, false)).toBeUndefined();
  });

  test("a call to action with a cards style is drawn as a call to action", () => {
    expect(choosePiece(registry, section("sectionCta", "white-cards"), true, false)).toBe(pageCta);
  });

  test("a style the theme does not declare gets the look for the section's type", () => {
    expect(choosePiece(registry, section("sectionCards", "gone"), true, false)).toBeUndefined();
    expect(choosePiece(registry, section("sectionCta", "gone"), true, false)).toBe(pageCta);
  });

  test("the anchor id picks nothing: it is only a link target", () => {
    const anchored = { ...section("sectionCards"), settings: { anchorId: "white-cards" } } as PTBlock;
    expect(choosePiece(registry, anchored, true, false)).toBeUndefined();
  });

  test("the pair is taken only when its type and its style both match", () => {
    const wrongType = planRuns(registry, [section("sectionInstall", "install-card"), section("sectionFaq", "install-cta")], true, false);
    expect(wrongType.map((r) => r.kind)).toEqual(["piece", "plain"]);
    expect(wrongType[0]).toMatchObject({ pair: undefined });
    const noStyle = planRuns(registry, [section("sectionInstall", "install-card"), section("sectionCta")], true, false);
    expect(noStyle).toHaveLength(2);
    const rightType = planRuns(registry, [section("sectionInstall", "install-card"), section("sectionCta", "install-cta")], true, false);
    expect(rightType).toHaveLength(1);
    expect((rightType[0] as { pair?: PTBlock }).pair?._type).toBe("sectionCta");
  });

  test("a paired style on its own gets the look for its type", () => {
    const runs = planRuns(registry, [section("sectionCta", "install-cta")], true, false);
    expect(runs).toMatchObject([{ kind: "piece", draw: pageCta }]);
  });

  test("only the opening hero is a design hero; a later hero is left to Sill's renderer", () => {
    const blocks = [section("sectionHero"), section("sectionCards", "white-cards"), section("sectionHero")];
    const runs = planRuns(registry, blocks, false, true);
    expect(runs.map((r) => r.kind)).toEqual(["piece", "piece", "plain"]);
  });
});

describe("the theme's section styles", () => {
  test("no theme file chooses a piece or a label by anchor id", () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(dir, entry.name)) : /\.(ts|astro)$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [join(dir, entry.name)] : []);
    for (const file of files(import.meta.dir)) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/kickers|kickerFor|byAnchor/);
      expect(source).not.toMatch(/anchorOf\([^)]*\)\s*===|=== anchorOf/);
    }
  });
});

describe("the page's single h1", () => {
  test("a hidden opening hero does not count as opening", () => {
    expect(opensWithHero([hidden("sectionHero"), section("sectionCards", "white-cards")])).toBe(false);
  });
  test("the first visible block decides", () => {
    expect(opensWithHero([hidden("sectionCards"), section("sectionHero")])).toBe(true);
    expect(opensWithHero([section("sectionCards"), section("sectionHero")])).toBe(false);
  });
  test("no hero is a design hero when the page does not open with one", () => {
    const runs = planRuns(registry, [section("sectionCards", "white-cards"), section("sectionHero")], false, false);
    expect(heroes(runs)).toHaveLength(0);
  });
  test("the home page's opening hero is the home hero, any other page's the page hero", () => {
    expect(choosePiece(registry, section("sectionHero"), true, true)).toBe(homeHero);
    expect(choosePiece(registry, section("sectionHero"), false, true)).toBe(pageHero);
    for (const isHome of [true, false]) expect(choosePiece(registry, section("sectionHero"), isHome, false)).toBeUndefined();
  });
});

// The templates and pieces are Astro files, which bun cannot load, so the
// tests below read their source: each rule that has no logic to run is
// pinned in place.

describe("templates and pieces keep what the editor wrote", () => {
  test("a sectioned page without an opening hero shows its title and its excerpt", () => {
    const page = src("singular.astro");
    expect(page).toMatch(/!opens && <h1[^>]*>\{entry\.title\}/);
    expect(page).toMatch(/!opens && entry\.excerpt\?\.trim\(\) && <p class="sill-lead">\{entry\.excerpt\}/);
  });
  test("the templates decide the h1 from the visible sections", () => {
    for (const file of ["singular.astro", "page-home.astro"]) expect(src(file)).toContain("opensWithHero(entry.body)");
  });
  test("each configured anchor id is put on rendered content", () => {
    expect(src("components/PageCta.astro")).toMatch(/<section class="page-cta" id=\{anchor \|\| undefined\}/);
    expect(src("components/home/RunSill.astro")).toMatch(/class="run-cta" id=\{ctaId\}/);
    const modes = src("components/live-or-static/Modes.astro");
    expect(modes).toMatch(/class="modes" id=\{anchor \|\| undefined\}/);
    expect(modes).toMatch(/class="mode-pick" id=\{i === 0 \? pickId : undefined\}/);
  });
  test("no section anchor can take the id of the header's menu", () => {
    const layout = src("Layout.astro");
    const id = /popovertarget="([^"]+)"/.exec(layout)?.[1] ?? "";
    expect(layout).toContain(`<ul class="site-nav-list" id="${id}" popover>`);
    // Sill accepts letters, digits, - and _ in an anchor (api/internal/content/sections.go).
    expect(id).toMatch(/[^A-Za-z0-9_-]/);
  });
  test("extra paragraphs in a mode or its pick column are drawn, not dropped", () => {
    const modes = src("components/live-or-static/Modes.astro");
    expect(modes.match(/<PortableText blocks=\{(mode|picks\[i\])\.extra\}/g)).toHaveLength(2);
  });
});
