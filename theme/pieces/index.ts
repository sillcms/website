// Which component draws which page section. A section is matched by its
// anchor id first (Settings, Anchor in the admin) when its type is the one
// the piece reads, then by its type alone. Every section without a match is
// drawn by Sill's own section renderer, so a page an editor adds or reorders
// still renders. The rules are in plan.ts.
import type { PTBlock } from "../../../lib/cms";
import { features } from "./features";
import { home } from "./home";
import { liveOrStatic } from "./live-or-static";
import { planRuns, type Run } from "./plan";
import { byType } from "./shared";
import { wordpress } from "./wordpress";

const registry = { byAnchor: { ...home, ...features, ...liveOrStatic, ...wordpress }, byType, homeHero: home.hero };

export type { Run };
export const runsFor = (visible: PTBlock[], isHome: boolean, opening: boolean): Run[] => planRuns(registry, visible, isHome, opening);
