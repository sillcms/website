// The dispatcher's decisions, kept free of components so tests can run them:
// which piece draws a section, and how a page's sections group into runs.
import type { PTBlock } from "../../../lib/cms";
import { anchorOf } from "../lib";
import type { Piece } from "./types";

export interface Registry {
  byAnchor: Record<string, Piece>;
  byType: Record<string, Piece>;
  homeHero: Piece;
}

export type Run =
  | { kind: "piece"; piece: Piece; block: PTBlock; pair: PTBlock | undefined }
  | { kind: "plain"; blocks: PTBlock[]; start: number };

export function choosePiece(registry: Registry, block: PTBlock, isHome: boolean, opening: boolean): Piece | undefined {
  // Only the page's opening hero is a design hero (it carries the h1). This is
  // decided before any anchor lookup, so a later hero is never drawn by a
  // piece that emits an h1, whatever its anchor.
  if (block._type === "sectionHero" && !opening) return undefined;
  const anchor = anchorOf(block);
  const byId = anchor ? registry.byAnchor[anchor] : undefined;
  // An anchor only picks a piece when the section has the type that piece
  // reads; otherwise the section falls through to the piece for its type, or
  // to Sill's renderer, so none of its content is lost.
  if (byId && byId.type === block._type) return byId;
  if (block._type === "sectionHero") return isHome ? registry.homeHero : registry.byType.sectionHero;
  return registry.byType[block._type];
}

/** Groups the visible sections: one run per piece, and one per stretch of anything else. */
export function planRuns(registry: Registry, visible: PTBlock[], isHome: boolean, opening: boolean): Run[] {
  const runs: Run[] = [];
  for (let i = 0; i < visible.length; i++) {
    const block = visible[i]!;
    const piece = choosePiece(registry, block, isHome, opening && i === 0);
    if (piece) {
      const next = visible[i + 1];
      // A pair is taken only when its anchor and its type both match.
      const pair = piece.pair && next && anchorOf(next) === piece.pair && next._type === piece.pairType ? next : undefined;
      if (pair) i++;
      runs.push({ kind: "piece", piece, block, pair });
      continue;
    }
    const last = runs.at(-1);
    if (last?.kind === "plain") last.blocks.push(block);
    else runs.push({ kind: "plain", blocks: [block], start: i });
  }
  return runs;
}
