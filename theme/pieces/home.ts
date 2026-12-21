// The home page's pieces, by anchor id (and "hero" for its opening hero).
import Agents from "../components/home/Agents.astro";
import Ai from "../components/home/Ai.astro";
import Editors from "../components/home/Editors.astro";
import FrontDoor from "../components/home/FrontDoor.astro";
import HomeHero from "../components/home/HomeHero.astro";
import HowSteps from "../components/home/HowSteps.astro";
import Languages from "../components/home/Languages.astro";
import Modes from "../components/home/Modes.astro";
import RunSill from "../components/home/RunSill.astro";
import WhyIntro from "../components/home/WhyIntro.astro";
import WhyTiles from "../components/home/WhyTiles.astro";
import WordPress from "../components/home/WordPress.astro";
import type { Piece } from "./types";

export const home: Record<string, Piece> & { hero: Piece } = {
  hero: { component: HomeHero, type: "sectionHero" },
  ai: { component: Ai, type: "sectionCards" },
  why: { component: WhyIntro, type: "sectionColumns" },
  "why-tiles": { component: WhyTiles, type: "sectionCards" },
  how: { component: FrontDoor, type: "sectionCards" },
  "how-steps": { component: HowSteps, type: "sectionCards" },
  editors: { component: Editors, type: "sectionCards" },
  agents: { component: Agents, type: "sectionCta" },
  languages: { component: Languages, type: "sectionCards" },
  "live-or-static": { component: Modes, type: "sectionCards" },
  wordpress: { component: WordPress, type: "sectionCards" },
  run: { component: RunSill, type: "sectionInstall", pair: "early-access", pairType: "sectionCta" },
};
