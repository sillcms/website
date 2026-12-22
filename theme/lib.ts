// Helpers the design pieces share: reading a section's fields with Sill's own
// readers, and the two ways the design sets a heading.
import type { PTBlock } from "../../lib/cms";
import { buttons, href, isObj, objects, sectionHidden, sectionId, sectionLabel, text, type SectionButton } from "../../lib/sections";

export type Card = { title: string; text: string; href: string };

/** The section's anchor id (Settings, Anchor in the admin), or "". */
export function anchorOf(block: PTBlock): string {
  const settings = isObj(block.settings) ? block.settings : {};
  return typeof settings.anchorId === "string" ? settings.anchorId : "";
}

/**
 * True when the first visible block is a hero section. That hero is the
 * page's only h1; any other page gets the entry title as its h1 from the
 * template. A hero further down is drawn by Sill's renderer, which sets it as
 * an h2.
 */
export function opensWithHero(blocks: PTBlock[]): boolean {
  const first = blocks.find((block) => !sectionHidden(block));
  return first?._type === "sectionHero";
}

/** The cards of a cards section that have a title. */
export function cardsOf(block: PTBlock): Card[] {
  return objects(block.cards).flatMap((card) => {
    const title = text(card.title).trim();
    return title ? [{ title, text: text(card.text).trim(), href: href(card.href) }] : [];
  });
}

export function headingOf(block: PTBlock): string {
  return text(block.heading).trim();
}

/**
 * The id of a section's heading. It comes from the section's own anchor or
 * key, so two sections with the same style on one page never share an id (a
 * shared id would give the second section the first one's accessible name).
 */
export function titleIdOf(block: PTBlock, fallback: string): string {
  return `${sectionId(block, fallback).id}-title`;
}

/**
 * The label to draw as its own eyebrow, for a style that has no kicker of its
 * own. A set label is always shown, except when the style draws the heading
 * as visible text and the label only repeats it ("Writing and editing" over
 * "Writing and editing"). A heading that is visually hidden or only an
 * aria-label does not count: then the label is the only visible title.
 * "" when there is nothing to add.
 */
export function eyebrowOf(block: PTBlock, headingVisible: boolean): string {
  const label = sectionLabel(block);
  if (!headingVisible) return label;
  return label.toLowerCase() === headingOf(block).replace(/\s+/g, " ").toLowerCase() ? "" : label;
}

/** The name screen readers hear for a section with no heading: its label, else the design's own words. */
export function sectionName(block: PTBlock, fallback: string): string {
  return sectionLabel(block) || fallback;
}

export function buttonsOf(block: PTBlock): SectionButton[] {
  return buttons(block);
}

/**
 * The design sets most section headings in two tones: the first clause in
 * ink, the rest dimmed. The split falls after the first comma or full stop
 * inside the heading, so an editor changes the split by changing the words.
 */
export function splitHeading(heading: string): [string, string] {
  const match = /^(.+?[,.])\s+(.+)$/.exec(heading);
  return match ? [match[1]!, match[2]!] : [heading, ""];
}

/** The hero sets its last word in italics: "Publish without *rebuilding.*" */
export function splitLastWord(heading: string): [string, string] {
  const at = heading.trimEnd().lastIndexOf(" ");
  return at > 0 ? [heading.slice(0, at + 1), heading.slice(at + 1)] : ["", heading];
}

/** A heading id near base that no authored anchor on the page already uses. */
export function headingIdAgainstAnchors(base: string, anchors: string[]): string {
  if (!anchors.includes(base)) return base;
  const stem = `${base}-heading`;
  if (!anchors.includes(stem)) return stem;
  let n = 2;
  while (anchors.includes(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}

/**
 * A card whose title starts with "Coming soon:" is a planned feature: the
 * design shows it as a dashed note under the cards, not as a card.
 */
export function comingSoon(card: Card): { label: string; title: string } | null {
  const match = /^(Coming soon):\s*(.+)$/i.exec(card.title);
  return match ? { label: match[1]!, title: match[2]! } : null;
}

export function isExternal(target: string): boolean {
  return /^https?:\/\//.test(target);
}
