// The pieces for a section with no style picked, by section type, on any
// page. The home page's opening hero has its own piece (index.ts).
import Comparison from "../components/Comparison.astro";
import PageCta from "../components/PageCta.astro";
import PageHero from "../components/PageHero.astro";
import type { SectionType } from "../../../lib/sections";
import type { Draw } from "./types";

export const byType: Partial<Record<SectionType, Draw>> = {
  sectionHero: PageHero,
  sectionComparison: Comparison,
  sectionCta: PageCta,
};
