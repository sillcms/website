// Which component draws which page section. A section is drawn by the piece
// of the style an editor picked for it (Settings, Style in the admin; the
// styles are in styles.ts), else by the piece for its type (shared.ts). Every
// other section is drawn by Sill's own section renderer, so a section an
// editor adds or reorders still renders. The rules are in plan.ts.
import type { PTBlock } from "../../../lib/cms";
import HomeHero from "../components/home/HomeHero.astro";
import { planRuns, type Run } from "./plan";
import { byType } from "./shared";
import { looks } from "./styles";

const registry = { looks, byType, homeHero: HomeHero };

export type { Run };
export const runsFor = (visible: PTBlock[], isHome: boolean, opening: boolean): Run[] => planRuns(registry, visible, isHome, opening);
