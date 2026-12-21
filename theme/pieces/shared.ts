// Pieces matched by section type, on any page.
import Comparison from "../components/Comparison.astro";
import PageCta from "../components/PageCta.astro";
import PageHero from "../components/PageHero.astro";
import type { Piece } from "./types";

export const byType: Record<string, Piece> = {
  sectionHero: { component: PageHero, type: "sectionHero" },
  sectionComparison: { component: Comparison, type: "sectionComparison" },
  sectionCta: { component: PageCta, type: "sectionCta" },
};
