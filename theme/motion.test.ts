// Runs inside a Sill checkout after scripts/run-local.sh:
// cd web && bun test src/themes/sill-site
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");

const blockAt = (css: string, start: string) => {
  const at = css.indexOf(start);
  if (at < 0) throw new Error(`missing block: ${start}`);
  const open = css.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}") {
      depth--;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error(`unclosed block: ${start}`);
};

const rule = (css: string, pattern: RegExp, name: string) => {
  const match = pattern.exec(css);
  if (!match) throw new Error(`missing rule: ${name}`);
  return match[1] ?? "";
};

describe("motion that starts by itself", () => {
  test("the split-flap board runs once for under five seconds, then holds its final state", () => {
    const css = read("components/board.css");
    expect(css).not.toContain("animation-iteration-count: infinite");
    const motion = blockAt(css, "@media (prefers-reduced-motion: no-preference)");
    const animated = rule(motion, /\.sf-flip\s*>\s*\*,\s*\.sf-n\s*\{([^}]*)\}/, "board animation");
    expect(animated).toMatch(/(?:^|[;\s])animation-iteration-count:\s*1\s*(?:;|$)/);
    const duration = /animation-duration:\s*([\d.]+)s/.exec(animated);
    if (!duration) throw new Error("board.css: no animation duration inside the reduced-motion condition");
    expect(Number(duration[1])).toBeLessThanOrEqual(5);
    expect(css).toContain(".sf-tA, .sf-bA, .sf-fTA, .sf-fBB { opacity: 0; }");
    expect(css).toContain(".sf-n12 { visibility: hidden; }");
  });

  test("the link chevron moves only when motion is preferred, forward in each writing direction", () => {
    const css = read("design.css");
    const motion = blockAt(css, "@media (prefers-reduced-motion: no-preference) { .mlink svg");
    expect(motion).toContain("transition: translate");
    const hover = blockAt(css, "@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    expect(hover).toContain(".mlink:hover svg { translate: 3px 0; }");
    expect(hover).toContain('&:root[dir="rtl"] .mlink:hover svg { translate: -3px 0; }');
  });
});

describe("scriptless interactive state", () => {
  test("the steps terminal falls back to its first panel when every item is closed", () => {
    const css = read("components/home/how-steps.css");
    const fallback = rule(
      css,
      /\.fd:not\(:has\(\.fd-item\[open\]\)\)\s+\.fd-panel-1,[\s\S]*?\.fd-panel-4\s*\{([^}]*)\}/,
      "closed-terminal fallback",
    );
    expect(fallback).toContain("opacity: 1");
    expect(fallback).toContain("filter: none");
    expect(fallback).toContain("translate: 0;");
    expect(fallback).not.toContain("display: none");
  });
});
