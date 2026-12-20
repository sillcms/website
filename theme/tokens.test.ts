// Runs inside a Sill checkout after scripts/run-local.sh (it imports Sill's
// contrast helper): cd web && bun test src/themes/sill-site
import { describe, expect, test } from "bun:test";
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

// Site kit colours used for text outside the token set, with their grounds.
const extras: [string, string, string][] = [
  ["ink 2 on cream", "#4e4670", "#faf7f2"],
  ["ink 2 on white", "#4e4670", "#ffffff"],
  ["ink 2 on sand", "#4e4670", "#f1ece3"],
  ["muted on sand", "#6b6489", "#f1ece3"],
  ["white on violet", "#ffffff", "#6347e0"],
  ["lavender on violet", "#f3efff", "#6347e0"],
  ["cream on ink", "#faf7f2", "#241c4a"],
  ["lilac on ink tint", "#e4defa", "#352b66"],
  ["command on ink", "#ece8fb", "#241c4a"],
  ["prompt on ink", "#b9a6ff", "#241c4a"],
  ["peach ink on white", "#9a3412", "#ffffff"],
  ["green on white", "#15803d", "#ffffff"],
  ["board head on ink", "#cfc7ec", "#241c4a"],
  ["board FRESH on orange", "#1c1538", "#e06d22"],
];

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
      expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
