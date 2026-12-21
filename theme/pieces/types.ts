// What every design piece receives from the section dispatcher.
import type { PTBlock } from "../../../lib/cms";

export type Jump = { id: string; label: string };

export interface PieceProps {
  /** The page section this piece draws. */
  block: PTBlock;
  /** The section right after it, when the registry pairs the two (see Piece.pair). */
  pair?: PTBlock | undefined;
  /** The page's other sections that have a kicker, for a hero's jump links. */
  jumps: Jump[];
  /** The entry's title, which an inner page's hero shows as its eyebrow. */
  title: string;
}

export interface Piece {
  // An Astro component that takes PieceProps.
  component: (props: PieceProps) => unknown;
  /** Anchor id of a section that follows this one and is drawn by the same piece. */
  pair?: string;
}
