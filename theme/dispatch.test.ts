// Runs inside a Sill checkout after scripts/run-local.sh:
// cd web && bun test src/themes/sill-site
// The dispatcher's rules (pieces/plan.ts), run on a registry of stand-in
// pieces so no component has to load.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PTBlock } from "../../lib/cms";
import { isKnownSection } from "../../lib/sections";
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

// styles.ts imports Astro components, which bun cannot load, so these tests
// read the table from its source: each style is one line with its key, and
// the type it belongs to is the last "sectionX: [" above it.
type Declared = { type: string; key: string; label: string; description: string; draws: boolean; pair: { type: string; style: string } | undefined };
function declaredStyles(): Declared[] {
  let type = "";
  return readFileSync(join(import.meta.dir, "pieces/styles.ts"), "utf8").split("\n").flatMap((line) => {
    const opens = /^ {2}(section\w+): \[$/.exec(line);
    if (opens) type = opens[1]!;
    const key = /\{ key: "([^"]*)", label: "([^"]*)", description: "((?:[^"\\]|\\.)*)"/.exec(line);
    if (!key) return [];
    const pair = /pair: \{ type: "(\w+)", style: "([^"]*)" \}/.exec(line);
    return [{ type, key: key[1]!, label: key[2]!, description: key[3]!, draws: /draws: \w+/.test(line), pair: pair ? { type: pair[1]!, style: pair[2]! } : undefined }];
  });
}

describe("the theme's section styles", () => {
  const styles = declaredStyles();
  const declared = (type: string, key: string) => styles.some((style) => style.type === type && style.key === key);

  test("every key is valid and unique per type, with a label and a description", () => {
    expect(styles.length).toBeGreaterThan(10);
    for (const style of styles) {
      expect(isKnownSection(style.type)).toBe(true);
      expect(style.key).toMatch(/^[a-z0-9-]{1,40}$/);
      expect(styles.filter((other) => other.type === style.type && other.key === style.key)).toHaveLength(1);
      expect(style.label.trim()).not.toBe("");
      expect(style.description.trim()).not.toBe("");
    }
  });

  test("a pair names a declared style, and a style without a piece is some style's pair", () => {
    for (const style of styles) {
      if (style.pair) expect(declared(style.pair.type, style.pair.style)).toBe(true);
      if (!style.draws) expect(styles.some((lead) => lead.pair?.type === style.type && lead.pair.style === style.key)).toBe(true);
    }
  });

  test("the theme module offers these styles to the admin", () => {
    expect(src("index.ts")).toMatch(/export const sectionStyles = looks;/);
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
    expect(src("components/features/ComingNext.astro")).toMatch(/class="fnext-cta" id=\{ctaId\}/);
    const modes = src("components/live-or-static/Modes.astro");
    expect(modes).toMatch(/class="modes" id=\{anchor \|\| undefined\}/);
    expect(modes).toMatch(/class="mode-pick" id=\{i === 0 \? pickId : undefined\}/);
  });
  test("extra paragraphs in a mode or its pick column are drawn, not dropped", () => {
    const modes = src("components/live-or-static/Modes.astro");
    expect(modes.match(/<PortableText blocks=\{(mode|picks\[i\])\.extra\}/g)).toHaveLength(2);
  });
});
