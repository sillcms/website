// Which component draws which page section. A section is matched by its
// anchor id first (Settings, Anchor in the admin), then by its type. Every
// section without a match is drawn by Sill's own section renderer, so a page
// an editor adds or reorders still renders.
import type { PTBlock } from "../../../lib/cms";
import { anchorOf } from "../lib";
import { features } from "./features";
import { home } from "./home";
import { liveOrStatic } from "./live-or-static";
import { byType } from "./shared";
import type { Piece } from "./types";
import { wordpress } from "./wordpress";

const byAnchor: Record<string, Piece> = { ...home, ...features, ...liveOrStatic, ...wordpress };

export function pieceFor(block: PTBlock, isHome: boolean): Piece | undefined {
  const anchor = anchorOf(block);
  if (anchor && byAnchor[anchor]) return byAnchor[anchor];
  if (block._type === "sectionHero") return isHome ? home.hero : byType.sectionHero;
  return byType[block._type];
}
