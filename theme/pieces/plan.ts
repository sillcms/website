// The dispatcher's decisions, kept free of components so tests can run them:
// which piece draws a section, and how a page's sections group into runs.
import type { PTBlock } from "../../../lib/cms";
import { sectionStyle, type SectionType } from "../../../lib/sections";
import type { Draw, Look, Looks } from "./types";

export interface Registry {
  /** The theme's section styles (styles.ts). */
  looks: Looks;
  /** The piece for a section type with no style picked. */
  byType: Partial<Record<SectionType, Draw>>;
  /** The home page's opening hero. */
  homeHero: Draw;
}

export type Run =
  | { kind: "piece"; draw: Draw; block: PTBlock; pair: PTBlock | undefined }
  | { kind: "plain"; blocks: PTBlock[]; start: number };

/** The section's style when this theme declares it for the section's type (Sill's own reader). */
export function lookOf(registry: Registry, block: PTBlock): Look | undefined {
  return sectionStyle(block, registry.looks) as Look | undefined;
}

export function choosePiece(registry: Registry, block: PTBlock, isHome: boolean, opening: boolean): Draw | undefined {
  // Only the page's opening hero is a design hero (it carries the h1), so a
  // later hero is never drawn by a piece that emits an h1.
  if (block._type === "sectionHero") return opening ? (isHome ? registry.homeHero : registry.byType.sectionHero) : undefined;
  return lookOf(registry, block)?.draws ?? registry.byType[block._type as SectionType];
}

/** Groups the visible sections: one run per piece, and one per stretch of anything else. */
export function planRuns(registry: Registry, visible: PTBlock[], isHome: boolean, opening: boolean): Run[] {
  const runs: Run[] = [];
  for (let i = 0; i < visible.length; i++) {
    const block = visible[i]!;
    const draw = choosePiece(registry, block, isHome, opening && i === 0);
    if (draw) {
      const want = lookOf(registry, block)?.pair;
      const next = visible[i + 1];
      // The next section joins only with the type and the style the look names.
      const pair = want && next && next._type === want.type && lookOf(registry, next)?.key === want.style ? next : undefined;
      if (pair) i++;
      runs.push({ kind: "piece", draw, block, pair });
      continue;
    }
    const last = runs.at(-1);
    if (last?.kind === "plain") last.blocks.push(block);
    else runs.push({ kind: "plain", blocks: [block], start: i });
  }
  return runs;
}
