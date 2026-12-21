// Runs inside a Sill checkout after scripts/run-local.sh (it imports Sill's
// contrast helper): cd web && bun test src/themes/sill-site
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contrastRatio } from "../../lib/theme";
import { tokens } from "./tokens";

// Text pairs the theme and Sill's shared section styles use.
const pairs = [
  ["text", "bg"],
  ["muted", "bg"],
  ["text", "surface"],
  ["muted", "surface"],
  ["onAccent", "accent"],
  ["accent", "bg"],
  ["accent", "surface"],
] as const;

// Colours the theme uses outside the token set are read from its CSS files, so
// a colour changed there changes the test input. Each helper throws when the
// value is missing, so a renamed rule fails loudly instead of passing.
const dir = import.meta.dir;
const read = (file: string) => readFileSync(join(dir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const css = {
  layout: read("layout.css"),
  design: read("design.css"),
  sections: read("sections.css"),
  board: read("components/board.css"),
  run: read("components/home/run-sill.css"),
  wordpress: read("components/home/wordpress.css"),
};

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
// Innermost `selector { declarations }` blocks of a file, however deeply wrapped.
const blocks = (src: string) =>
  [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1]!.split(",").map(norm),
    body: m[2]!,
  }));

function prop(file: keyof typeof css, selector: string, name: string): string {
  const found = blocks(css[file]).filter((b) => b.selectors.includes(norm(selector)));
  for (const b of found.reverse()) {
    const m = b.body.match(new RegExp(`(?:^|[;\\s])${name.replace(/-/g, "\\-")}\\s*:\\s*([^;]+)`));
    if (m) return resolve(m[1]!.trim());
  }
  throw new Error(`${file}.css: no "${name}" in a rule for "${selector}"`);
}

function resolve(value: string): string {
  const v = value.match(/^var\((--[\w-]+)\)$/);
  if (!v) return value.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, "#$1$1$2$2$3$3");
  const t = v[1]!.match(/^--color-(bg|surface|text|muted|accent|border)$/);
  if (t) return tokens.light[t[1] as keyof typeof tokens.light];
  const m = (css.layout.match(new RegExp(`${v[1]}\\s*:\\s*([^;]+);`)) ?? css.design.match(new RegExp(`${v[1]}\\s*:\\s*([^;]+);`)));
  if (!m) throw new Error(`layout.css, design.css: no ${v[1]}`);
  return resolve(m[1]!.trim());
}

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, "0");
// "rgb(r, g, b)" or "rgba(r, g, b, a)" laid over a solid ground, as hex. The
// ground is what the browser paints under the overlay, so the ratio is the
// one on the screen, not the one on the layer's own colour.
function over(color: string, ground: string): string {
  const m = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
  if (!m) return color;
  const alpha = m[4] === undefined ? 1 : Number(m[4]);
  const g = [1, 3, 5].map((i) => parseInt(ground.slice(i, i + 2), 16));
  return "#" + [1, 2, 3].map((i, k) => hex2(alpha * Number(m[i]) + (1 - alpha) * g[k]!)).join("");
}
const solid = (color: string) => over(color, "#000000");
const kit = (name: string) => resolve(`var(--sill-${name})`);
const cream = tokens.light.bg;
const white = tokens.light.surface;
const install = ".cms-section .cms-install-box";
const dark = ".cms-section-bg-dark .cms-card";
const board = ".sf-board";
const violet = () => resolve("var(--violet)");
// The WordPress cards sit on the violet panel as a translucent layer.
const wpCard = () => over(prop("wordpress", ".wpp-card", "background"), violet());

// Site kit colours used for text outside the token set, with their grounds.
const extras: [string, () => string, () => string][] = [
  ["ink 2 on cream", () => kit("ink-2"), () => cream],
  ["ink 2 on white", () => prop("sections", ".cms-faq-answer", "color"), () => prop("sections", ".cms-faq", "background")],
  ["ink 2 on sand", () => kit("ink-2"), () => kit("sand")],
  ["muted on sand", () => tokens.light.muted, () => prop("sections", ".cms-section-bg-muted", "--cms-section-bg")],
  ["white on violet", () => prop("sections", ".cms-comparison .cms-comparison-highlight", "color"), () => prop("sections", ".cms-comparison .cms-comparison-highlight", "background")],
  ["lavender on violet", () => kit("on-dark"), () => kit("violet")],
  ["cream on ink", () => cream, () => prop("sections", ".cms-section-bg-dark", "--cms-section-bg")],
  ["lilac on ink tint", () => prop("sections", `${dark} p`, "color"), () => prop("sections", dark, "background")],
  ["command on ink", () => prop("sections", install, "color"), () => prop("sections", install, "background")],
  ["prompt on ink", () => prop("sections", `${install} pre::before`, "color"), () => prop("sections", install, "background")],
  ["run command on its bar", () => solid(prop("run", ".run-code", "color")), () => resolve(prop("run", ".run-command", "background"))],
  ["run prompt on its bar", () => solid(prop("run", ".run-prompt", "color")), () => resolve(prop("run", ".run-command", "background"))],
  ["WordPress card text on the composited card", () => solid(prop("wordpress", ".wpp-card-text", "color")), wpCard],
  ["peach ink on white", () => prop("sections", ".cms-comparison-partial .cms-comparison-icon::before", "color"), () => white],
  ["green on white", () => prop("sections", ".cms-comparison-yes .cms-comparison-icon::before", "color"), () => white],
  ["board head on ink", () => prop("board", ".sf-head", "color"), () => prop("board", board, "background")],
  ["board FRESH top on orange", () => prop("board", ".sf-top.sf-b", "color"), () => prop("board", ".sf-top.sf-b", "background")],
  ["board FRESH bottom on orange", () => prop("board", ".sf-bot.sf-b", "color"), () => prop("board", ".sf-bot.sf-b", "background")],
];

describe("the install command is readable", () => {
  // Sill's global `:not(pre) > code` paints a lavender chip behind inline code;
  // the command sits on the dark bar, so its own rule must clear that field.
  test("the command has no field of its own over the bar", () => {
    expect(prop("run", ".run-code", "background")).toBe("none");
  });
});

describe("sill-site tokens meet WCAG AA", () => {
  for (const mode of ["light", "dark"] as const) {
    for (const [fg, bg] of pairs) {
      test(`${mode}: ${fg} on ${bg}`, () => {
        expect(contrastRatio(tokens[mode][fg], tokens[mode][bg])).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  for (const [label, fg, bg] of extras) {
    test(label, () => {
      expect(contrastRatio(fg(), bg())).toBeGreaterThanOrEqual(4.5);
    });
  }
});
