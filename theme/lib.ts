// Helpers the design pieces share: reading a section's fields with Sill's own
// readers, and the two ways the design sets a heading.
import type { PTBlock } from "../../lib/cms";
import { buttons, href, isObj, objects, sectionHidden, sectionId, sectionLabel, text, type SectionButton } from "../../lib/sections";

/** linkLabel is "" when the title itself is the link. */
export type Card = { title: string; text: string; href: string; linkLabel: string; badge: string };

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

const oneLine = (value: unknown): string => text(value).replace(/\s+/g, " ").trim();

/** The cards of a cards section that have a title. */
export function cardsOf(block: PTBlock): Card[] {
  return objects(block.cards).flatMap((card) => {
    const title = text(card.title).trim();
    return title ? [{ title, text: text(card.text).trim(), href: href(card.href), linkLabel: oneLine(card.linkLabel), badge: oneLine(card.badge) }] : [];
  });
}

export function headingOf(block: PTBlock): string {
  return text(block.heading).trim();
}

/** The section's intro, the paragraph under or beside its heading. */
export function introOf(block: PTBlock): string {
  return text(block.intro).trim();
}

/** The badge of one FAQ item, by the item's place in the stored list (FaqItem.index). */
export function faqBadge(block: PTBlock, index: number): string {
  const item: unknown = Array.isArray(block.items) ? block.items[index] : undefined;
  return isObj(item) ? oneLine(item.badge) : "";
}

/**
 * A column has no badge field, so words in brackets at the end of its heading
 * are its badge: "Live, from the cache (Default)".
 */
export function splitBadge(heading: string): [title: string, badge: string] {
  const match = /^(.+?)\s*\(([^()]+)\)$/.exec(heading.trim());
  return match ? [match[1]!, match[2]!.trim()] : [heading.trim(), ""];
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
 * inside the heading, else before "and" or "on", so an editor changes the
 * split by changing the words. A heading with none of these has one tone.
 */
export function splitHeading(heading: string): [string, string] {
  const match = /^(.+?[,.])\s+(.+)$/.exec(heading) ?? /^(.+?)\s+((?:and|on)\s.+)$/.exec(heading);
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
 * Cards apart from the ones with a badge ("Coming soon"): some styles draw
 * planned work as a note under the cards, not as a card.
 */
export function splitPlanned(cards: Card[]): { regular: Card[]; planned: Card[] } {
  return { regular: cards.filter((card) => !card.badge), planned: cards.filter((card) => card.badge) };
}

/** True for the address of a GitHub repository itself, not of a page inside one. */
export function isRepository(target: string): boolean {
  return /^https:\/\/(www\.)?github\.com\/[^/?#]+\/[^/?#]+\/?$/.test(target);
}

export function isExternal(target: string): boolean {
  return /^https?:\/\//.test(target);
}
