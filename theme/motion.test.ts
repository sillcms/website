// Runs inside a Sill checkout after scripts/run-local.sh:
// cd web && bun test src/themes/sill-site
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");

describe("motion that starts by itself", () => {
  test("the split-flap board runs once for under five seconds, then holds its final state", () => {
    const css = read("components/board.css");
    expect(css).not.toContain("animation-iteration-count: infinite");
    expect(css).toContain("animation-iteration-count: 1");
    const duration = /animation-duration:\s*([\d.]+)s/.exec(css);
    if (!duration) throw new Error("board.css: no animation duration");
    expect(Number(duration[1])).toBeLessThanOrEqual(5);
    expect(css).toContain(".sf-tA, .sf-bA, .sf-fTA, .sf-fBB { opacity: 0; }");
    expect(css).toContain(".sf-n12 { visibility: hidden; }");
  });

  test("the link chevron moves only when motion is preferred", () => {
    const css = read("design.css");
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.mlink svg \{ transition:/);
    expect(css).toMatch(/@media \(hover: hover\) and \(pointer: fine\) and \(prefers-reduced-motion: no-preference\)[\s\S]*?\.mlink:hover svg/);
  });
});

describe("scriptless interactive state", () => {
  test("the steps terminal falls back to its first panel when every item is closed", () => {
    const css = read("components/home/how-steps.css");
    expect(css).toMatch(/\.fd:not\(:has\(\.fd-item\[open\]\)\) \.fd-panel-1,\s*\.fd:has\(\.fd-item:nth-child\(1\)\[open\]\)/);
  });
});
