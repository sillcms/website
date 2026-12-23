// `draws` exists because these pieces own their whole band rather than fit
// inside Sill's section wrapper. A style with `pair` is one design piece split
// over two adjacent sections: the first draws both, so the second has no
// `draws`. Anchor ids play no part here; they are only link targets.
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
    { key: "white-cards", label: "White cards", description: "White cards, two per row. A card with a badge becomes a dashed note under them.", draws: Ai },
    { key: "bento", label: "Bento tiles", description: "One wide night tile, then a sand and an ink tile, each card beside a picture of the product.", draws: WhyTiles },
    { key: "request-diagram", label: "Request diagram", description: "The cards on a request diagram: the visitor, the public front door, then three services in the private network. A badge is the small line above a name. With more or fewer than five cards they show as plain cards.", draws: FrontDoor },
    { key: "steps-terminal", label: "Steps beside a terminal", description: "A numbered accordion, one card per step, beside a terminal that follows the open step.", draws: HowSteps },
    { key: "editorial-board", label: "Editorial board", description: "The editorial board picture with the cards as three columns under it. A card with a badge becomes a line below.", draws: Editors },
    { key: "language-panel", label: "Language panel", description: "Language tabs over a violet panel, with the cards as a list beside it.", draws: Languages },
    { key: "mode-shots", label: "Mode shots", description: "A sand band with two cards, each under a product shot (settings, deploys).", draws: HomeModes },
    { key: "importer-panel", label: "Importer panel", description: "A violet panel with the cards in white on translucent tiles. A card with a badge becomes a note below.", draws: WordPress },
    { key: "feature-grid", label: "Feature grid", description: "A centred heading over white cards, each with a small picture of the admin. Without a heading, it continues the grid above.", draws: FeatureGroup },
    { key: "roadmap", label: "Roadmap", description: "The heading on the left, the cards as a list of planned work on the right, each with its badge.", draws: ComingNext },
    { key: "numbered-steps", label: "Numbered steps", description: "The heading on the left, the cards as numbered steps on one white card on the right.", draws: Switch },
    { key: "numbered-cards", label: "Numbered cards", description: "Numbered white cards, two per row.", draws: Changes },
  ],
  sectionColumns: [
    { key: "intro-note", label: "Intro with a note", description: "The first column is the heading and intro, the second a bold note under it.", draws: WhyIntro },
    { key: "mode-cards", label: "Mode cards", description: "A white card per column with a list of checks and caveats; words in brackets at the end of a heading become a badge. Takes the \"When to pick\" columns right after it.", draws: Modes, pair: { type: "sectionColumns", style: "mode-picks" } },
    { key: "mode-picks", label: "When to pick", description: "Drawn as a sand box inside each mode card above it (style \"Mode cards\")." },
  ],
  sectionCta: [
    { key: "night-terminal", label: "Night band with a terminal", description: "A full-width night band: heading, text and link beside an agent session terminal.", draws: Agents },
    { key: "install-cta", label: "Install call to action", description: "Drawn inside the install card above it (style \"Install card\"), beside the split-flap board." },
  ],
  sectionInstall: [
    { key: "install-card", label: "Install card", description: "A white card with the command on an ink strip and the split-flap board. Takes an \"Install call to action\" right after it.", draws: RunSill, pair: { type: "sectionCta", style: "install-cta" } },
  ],
  sectionFaq: [
    { key: "split-answers", label: "Heading beside answers", description: "The heading on the left, each question and answer on one white card on the right.", draws: Fit },
  ],
};
