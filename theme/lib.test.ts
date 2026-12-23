// Runs inside a Sill checkout after scripts/run-local.sh:
// cd web && bun test src/themes/sill-site
// The helpers in lib.ts that read words and addresses.
import { expect, test } from "bun:test";
import { isRepository, splitBadge, splitHeading } from "./lib";

test("only a repository's own address is the repository link, not a page inside it", () => {
  for (const url of ["https://github.com/sillcms/sill", "https://github.com/sillcms/sill/"]) expect(isRepository(url)).toBe(true);
  for (const url of ["https://github.com/sillcms/sill/tree/main/docs", "https://github.com/sillcms/sill/issues?q=is%3Aopen", "https://github.com/sillcms/sill#quick-start", "https://github.com/sillcms", "https://example.com/sillcms/sill", "/features/"]) {
    expect(isRepository(url)).toBe(false);
  }
});

test("a heading is split after its first clause, else before \"and\" or \"on\"", () => {
  expect(splitHeading("Ready for AI, with people still deciding.")).toEqual(["Ready for AI,", "with people still deciding."]);
  expect(splitHeading("One front door. Everything else stays private.")).toEqual(["One front door.", "Everything else stays private."]);
  expect(splitHeading("One setting between a live site and plain files.")).toEqual(["One setting between a live site", "and plain files."]);
  expect(splitHeading("Bring the site with you.")).toEqual(["Bring the site with you.", ""]);
});

test("brackets inside a heading are not a badge", () => {
  expect(splitBadge("Live, from the cache (Default)")).toEqual(["Live, from the cache", "Default"]);
  expect(splitBadge("Live (cached) pages")).toEqual(["Live (cached) pages", ""]);
  expect(splitBadge("(Default)")).toEqual(["(Default)", ""]);
});
