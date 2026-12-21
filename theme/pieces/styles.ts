// The theme's section styles: every look the design has for a page section,
// by section type. index.ts exports this table as the theme's sectionStyles,
// so each look shows in the admin's Style dropdown for its type, and an
// editor picks the look per section (stored as settings.style).
//
// `draws` is the component that draws a section with that look. `pair` makes
// the look take the section right after it too, when that section has the
// given type and style: the two are one piece of the design. A style with no
// `draws` is only ever drawn with the section above it; on its own, the
// section gets the theme's look for its type.
//
// Anchor ids play no part here: they are only the targets of links.
import ComingNext from "../components/features/ComingNext.astro";
import FeatureGroup from "../components/features/FeatureGroup.astro";
import Agents from "../components/home/Agents.astro";
import Ai from "../components/home/Ai.astro";
import Editors from "../components/home/Editors.astro";
import FrontDoor from "../components/home/FrontDoor.astro";
import HowSteps from "../components/home/HowSteps.astro";
import Languages from "../components/home/Languages.astro";
import HomeModes from "../components/home/Modes.astro";
import RunSill from "../components/home/RunSill.astro";
import WhyIntro from "../components/home/WhyIntro.astro";
import WhyTiles from "../components/home/WhyTiles.astro";
import WordPress from "../components/home/WordPress.astro";
import Modes from "../components/live-or-static/Modes.astro";
import Switch from "../components/live-or-static/Switch.astro";
import Changes from "../components/wordpress/Changes.astro";
import Fit from "../components/wordpress/Fit.astro";
import type { Looks } from "./types";

export const looks: Looks = {
  sectionCards: [
    { key: "white-cards", label: "White cards", description: "White cards that each end in a link. A card titled \"Coming soon: ...\" becomes a dashed note.", draws: Ai },
    { key: "bento", label: "Bento tiles", description: "One wide night tile, then a sand and an ink tile, each card beside a picture of the product.", draws: WhyTiles },
    { key: "request-diagram", label: "Request diagram", description: "The cards as services on the request diagram: the first is the public front door, the rest sit in the private network.", draws: FrontDoor },
    { key: "steps-terminal", label: "Steps beside a terminal", description: "A numbered accordion, one card per step, beside a terminal that follows the open step.", draws: HowSteps },
    { key: "editorial-board", label: "Editorial board", description: "The editorial board picture with the cards as three columns under it.", draws: Editors },
    { key: "language-panel", label: "Language panel", description: "Language tabs over a violet panel, with the cards as a list beside it.", draws: Languages },
    { key: "mode-shots", label: "Mode shots", description: "A sand band with two cards, each under a product shot (settings, deploys).", draws: HomeModes },
    { key: "importer-panel", label: "Importer panel", description: "A violet panel with the cards in white on translucent tiles.", draws: WordPress },
    { key: "feature-grid", label: "Feature grid", description: "A centred heading over white cards, each with a small picture of the admin. Without a heading, it continues the grid above.", draws: FeatureGroup },
    { key: "roadmap", label: "Roadmap", description: "The heading on the left, the cards as a list of planned work on the right. Takes a \"Roadmap call to action\" right after it.", draws: ComingNext, pair: { type: "sectionCta", style: "roadmap-cta" } },
    { key: "numbered-steps", label: "Numbered steps", description: "The heading on the left, the cards as numbered steps on one white card on the right.", draws: Switch },
    { key: "numbered-cards", label: "Numbered cards", description: "Numbered white cards, two per row.", draws: Changes },
  ],
  sectionColumns: [
    { key: "intro-note", label: "Intro with a note", description: "The first column is the heading and intro, the second a bold note under it.", draws: WhyIntro },
    { key: "mode-cards", label: "Mode cards", description: "A white card per column with a checked list. Takes the \"When to pick\" columns right after it.", draws: Modes, pair: { type: "sectionColumns", style: "mode-picks" } },
    { key: "mode-picks", label: "When to pick", description: "Drawn as a sand box inside each mode card above it (style \"Mode cards\")." },
  ],
  sectionCta: [
    { key: "night-terminal", label: "Night band with a terminal", description: "A full-width night band: heading, text and link beside an agent session terminal.", draws: Agents },
    { key: "install-cta", label: "Install call to action", description: "Drawn inside the install card above it (style \"Install card\"), beside the split-flap board." },
    { key: "roadmap-cta", label: "Roadmap call to action", description: "Drawn beside the roadmap above it (style \"Roadmap\")." },
  ],
  sectionInstall: [
    { key: "install-card", label: "Install card", description: "A white card with the command on an ink strip and the split-flap board. Takes an \"Install call to action\" right after it.", draws: RunSill, pair: { type: "sectionCta", style: "install-cta" } },
  ],
  sectionFaq: [
    { key: "split-answers", label: "Heading beside answers", description: "The heading on the left, each question and answer on one white card on the right.", draws: Fit },
  ],
};
