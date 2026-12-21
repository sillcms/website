// Runs inside a Sill checkout after scripts/run-local.sh:
// cd web && bun test src/themes/sill-site
// The dispatcher's rules (pieces/plan.ts), run on a registry of stand-in
// pieces so no component has to load.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PTBlock } from "../../lib/cms";
import { opensWithHero } from "./lib";
import { choosePiece, planRuns, type Registry } from "./pieces/plan";
import type { Piece } from "./pieces/types";

const stub = (type: string, extra: Partial<Piece> = {}): Piece => ({ component: () => null, type, ...extra });
const ai = stub("sectionCards");
const run = stub("sectionInstall", { pair: "early-access", pairType: "sectionCta" });
const registry: Registry = {
  byAnchor: { ai, run },
  byType: { sectionHero: stub("sectionHero"), sectionCta: stub("sectionCta") },
  homeHero: stub("sectionHero"),
};

const section = (type: string, anchorId = "", extra: Record<string, unknown> = {}): PTBlock =>
  ({ _type: type, _key: `${type}-${anchorId}`, settings: anchorId ? { anchorId } : {}, ...extra }) as PTBlock;
const hidden = (type: string): PTBlock => ({ ...section(type), settings: { hidden: true } }) as PTBlock;

describe("dispatcher", () => {
  test("a section whose type matches its anchor's piece uses that piece", () => {
    expect(choosePiece(registry, section("sectionCards", "ai"), true, false)).toBe(ai);
  });

  test("an anchor on the wrong section type falls back to Sill's renderer", () => {
    expect(choosePiece(registry, section("sectionFaq", "ai"), true, false)).toBeUndefined();
  });

  test("a call to action with a card anchor is drawn as a call to action, not as the cards", () => {
    expect(choosePiece(registry, section("sectionCta", "ai"), true, false)).toBe(registry.byType.sectionCta!);
  });

  test("the pair is taken only when its type matches too", () => {
    const wrongType = [section("sectionInstall", "run"), section("sectionFaq", "early-access")];
    const runs = planRuns(registry, wrongType, true, false);
    expect(runs.map((r) => r.kind)).toEqual(["piece", "plain"]);
    expect(runs[0]).toMatchObject({ pair: undefined });
    const rightType = planRuns(registry, [section("sectionInstall", "run"), section("sectionCta", "early-access")], true, false);
    expect(rightType).toHaveLength(1);
    expect(rightType[0]).toMatchObject({ kind: "piece" });
    expect((rightType[0] as { pair?: PTBlock }).pair?._type).toBe("sectionCta");
  });

  test("only the opening hero is a design hero; a later hero is left to Sill's renderer", () => {
    const blocks = [section("sectionHero"), section("sectionCards", "ai"), section("sectionHero")];
    const runs = planRuns(registry, blocks, false, true);
    expect(runs.map((r) => r.kind)).toEqual(["piece", "piece", "plain"]);
  });
});

describe("the page's single h1", () => {
  test("a hidden opening hero does not count as opening", () => {
    expect(opensWithHero([hidden("sectionHero"), section("sectionCards", "ai")])).toBe(false);
  });
  test("the first visible block decides", () => {
    expect(opensWithHero([hidden("sectionCards"), section("sectionHero")])).toBe(true);
    expect(opensWithHero([section("sectionCards"), section("sectionHero")])).toBe(false);
  });
  test("no hero is a design hero when the page does not open with one", () => {
    const runs = planRuns(registry, [section("sectionCards", "ai"), section("sectionHero")], false, false);
    expect(runs.filter((r) => r.kind === "piece" && r.piece.type === "sectionHero")).toHaveLength(0);
  });
  test("a later hero anchored to a hero piece is not drawn by it", () => {
    const withHero: Registry = { ...registry, byAnchor: { ...registry.byAnchor, hero: registry.homeHero } };
    const blocks = [section("sectionCards", "ai"), section("sectionHero", "hero")];
    for (const isHome of [true, false]) {
      const runs = planRuns(withHero, blocks, isHome, false);
      expect(runs.filter((r) => r.kind === "piece" && r.piece.type === "sectionHero")).toHaveLength(0);
      expect(choosePiece(withHero, section("sectionHero", "hero"), isHome, false)).toBeUndefined();
    }
  });
});

// The templates and pieces are Astro files, which bun cannot load, so these
// read their source: each rule that has no logic to run is pinned in place.
const dir = import.meta.dir;
const src = (file: string) => readFileSync(join(dir, file), "utf8");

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
