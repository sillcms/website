// The features page's pieces, by anchor id. The comparison (f-compare) is
// drawn by the shared Comparison piece, matched by type.
import ComingNext from "../components/features/ComingNext.astro";
import FeatureGroup from "../components/features/FeatureGroup.astro";
import type { Piece } from "./types";

const group: Piece = { component: FeatureGroup, type: "sectionCards" };

export const features: Record<string, Piece> = {
  "g-write": group,
  "g-write-2": group,
  "g-write-3": group,
  "g-seo": group,
  "g-seo-2": group,
  "g-deliver": group,
  "g-users": group,
  "g-dev": group,
  "f-next": { component: ComingNext, type: "sectionCards", pair: "f-next-cta", pairType: "sectionCta" },
};
