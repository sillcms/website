// The live-or-static page's pieces, by anchor id.
import Modes from "../components/live-or-static/Modes.astro";
import Switch from "../components/live-or-static/Switch.astro";
import type { Piece } from "./types";

export const liveOrStatic: Record<string, Piece> = {
  "los-modes": { component: Modes, type: "sectionColumns", pair: "los-pick", pairType: "sectionColumns" },
  "los-switch": { component: Switch, type: "sectionCards" },
};
