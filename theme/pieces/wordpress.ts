// The Sill-and-WordPress page's pieces, by anchor id.
import Changes from "../components/wordpress/Changes.astro";
import Fit from "../components/wordpress/Fit.astro";
import type { Piece } from "./types";

export const wordpress: Record<string, Piece> = {
  "wp-changes": { component: Changes, type: "sectionCards" },
  "wp-fit": { component: Fit, type: "sectionFaq" },
};
