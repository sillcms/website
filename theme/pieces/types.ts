// What every design piece receives from the section dispatcher, and the shape
// of the theme's section styles.
import type { PTBlock } from "../../../lib/cms";
import type { SectionStyle, SectionType } from "../../../lib/sections";

export type Jump = { id: string; label: string };

export interface PieceProps {
  /** The page section this piece draws. */
  block: PTBlock;
  /** The section right after it, when the piece's style pairs the two (see Look.pair). */
  pair?: PTBlock | undefined;
  /** The page's other sections that have an anchor id and a label (else a heading), for a hero's jump links. */
  jumps: Jump[];
  /** Every visible section anchor on the page, so generated ids never take one. */
  anchors: string[];
  /** The entry's title, which an inner page's hero shows as its eyebrow. */
  title: string;
}

/** An Astro component that takes PieceProps. */
export type Draw = (props: PieceProps) => unknown;

/**
 * One section style of this theme: Sill's SectionStyle (key, label and
 * description, which the admin lists) plus the piece that draws it. The
 * theme draws its sections itself (components/Sections.astro), so it uses
 * `draws` rather than Sill's `component`, whose props are Sill's wrapper's.
 */
export interface Look extends SectionStyle {
  draws?: Draw;
  /** Take the next section too when it has this type and style. */
  pair?: { type: SectionType; style: string };
}

export type Looks = Partial<Record<SectionType, readonly Look[]>>;
