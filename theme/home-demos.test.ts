// Runs inside a Sill checkout after scripts/run-local.sh:
// cd web && bun test src/themes/sill-site
import { describe, expect, test } from "bun:test";
import { finishPublish, initialHeroState, keptCount, publishPages, publishStep, selectEntry, startPublish } from "./components/home/hero-demo";
import { boardView } from "./components/home/editorial-board";
import { callVisibility, callsForRole, doneStep, replayTimes, replyForRole } from "./components/home/agent-session";
import { keyTarget } from "./components/home/demo-controls";
import { languageDemos } from "./components/home/languages";
import { copyFeedback } from "./components/home/run-sill";

describe("hero publish state", () => {
  test("the server state is today's finished December publish", () => {
    const state = initialHeroState();
    expect(state.selected).toBe("e41");
    expect(state.statuses.e41).toBe("Published");
    expect(state.pageState["/en/release-notes-december"]).toBe("purged");
    expect(state.step).toBe(5);
    expect(keptCount(state)).toBe(9);
  });

  test("publishing is immediate for the entry and repeatable for its pages", () => {
    let state = startPublish(initialHeroState(), "e42");
    expect(state.statuses.e42).toBe("Published");
    expect(state.step).toBe(1);
    // The opening picture's three purged pages go back to the cache.
    expect(keptCount(state)).toBe(12);
    const run = state.seq;
    state = publishStep(state, run, 3);
    state = publishPages(state, run, "e42", "purged");
    expect(state.pageState["/fr/blog"]).toBe("purged");
    expect(keptCount(state)).toBe(10);
    state = publishPages(state, run, "e42", "fresh");
    expect(state.pageState["/fr/blog"]).toBe("fresh");
    expect(keptCount(state)).toBe(10);
    state = publishPages(state, run, "e42", "settle");
    expect(state.pageState["/fr/blog"]).toBeUndefined();
    expect(keptCount(state)).toBe(12);

    const again = startPublish(state, "e42");
    expect(again.seq).toBe(run + 1);
    expect(again.statuses.e42).toBe("Published");
  });

  test("a later overlapping publish owns shared tiles, so stale timers cannot undo it", () => {
    let state = startPublish(initialHeroState(), "e58");
    const first = state.seq;
    state = startPublish(state, "e41");
    const second = state.seq;
    state = publishPages(state, first, "e58", "purged");
    state = publishPages(state, second, "e41", "purged");
    state = publishPages(state, first, "e58", "fresh");
    state = publishPages(state, first, "e58", "settle");
    // /en belongs to both runs. The older run may settle its unique tiles, but
    // the shared tile stays purged until the newer run reaches its own phases.
    expect(state.pageState["/en/spring-opening-hours"]).toBeUndefined();
    expect(state.pageState["/en"]).toBe("purged");
    expect(keptCount(state)).toBe(9);
    state = publishPages(state, second, "e41", "fresh");
    state = publishPages(state, second, "e41", "settle");
    expect(state.pageState["/en"]).toBeUndefined();
    expect(keptCount(state)).toBe(12);
  });

  test("workflow steps from an older run are ignored", () => {
    let state = startPublish(initialHeroState(), "e41");
    const first = state.seq;
    state = startPublish(state, "e42");
    expect(publishStep(state, first, 4).step).toBe(1);
    expect(publishStep(state, state.seq, 4).step).toBe(4);
  });

  test("with reduced motion a publish shows its finished picture at once", () => {
    const state = finishPublish(startPublish(initialHeroState(), "e58"), "e7");
    expect(state.step).toBe(5);
    expect(state.pageState).toEqual({ "/en/about": "purged" });
    expect(state.toasts[0]?.phase).toBe("shown");
    // Timers of the run it interrupted change nothing.
    expect(publishPages(state, 1, "e58", "purged").pageState).toEqual({ "/en/about": "purged" });
    expect(keptCount(startPublish(state, "e42"))).toBe(12);
  });

  test("selecting an entry is a pure selection change", () => {
    const state = selectEntry(initialHeroState(), "e7");
    expect(state.selected).toBe("e7");
    expect(state.statuses.e41).toBe("Published");
    expect(() => selectEntry(state, "missing")).toThrow();
  });
});

describe("editorial board state", () => {
  test("approve and undo derive exact inverse counts and notes", () => {
    expect(boardView(false)).toMatchObject({ reviewCount: 2, publishedCount: 1, note: "1 review waiting on you", reviewOpen: true, publishedOpen: false });
    expect(boardView(true)).toMatchObject({ reviewCount: 1, publishedCount: 2, note: "Nothing waiting on you", reviewOpen: false, publishedOpen: true });
  });
});

describe("agent session state", () => {
  test("contributors cannot publish and editors can", () => {
    const contributor = callsForRole("contributor");
    const editor = callsForRole("editor");
    expect(contributor).toHaveLength(5);
    expect(editor).toHaveLength(4);
    expect(contributor[3]?.result).toBe("403 · contributors can’t publish");
    expect(editor[3]?.result).toBe("published · purged 4 cache tags");
    expect(replyForRole("contributor")).toContain("sent them to an editor");
    expect(replyForRole("editor")).toContain("both notes are live");
  });

  test("call visibility is shown, running, then done", () => {
    expect(callVisibility(0, 0)).toEqual({ shown: false, done: false });
    expect(callVisibility(0, 1)).toEqual({ shown: true, done: false });
    expect(callVisibility(0, 2)).toEqual({ shown: true, done: true });
    expect(doneStep("contributor")).toBe(11);
    expect(doneStep("editor")).toBe(9);
  });

  test("the replay that starts by itself ends within five seconds, typed reply included", () => {
    for (const role of ["contributor", "editor"] as const) {
      const times = replayTimes(role, false);
      expect(times).toHaveLength(doneStep(role) + 1);
      expect(Math.max(...times) + 1400).toBeLessThanOrEqual(5000);
    }
    expect(replayTimes("contributor", true).at(-1)).toBe(6600);
  });
});

describe("keyboard movement", () => {
  const press = (key: string, modifiers = {}) => ({ key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...modifiers });

  test("arrows wrap, and Home and End reach the ends", () => {
    expect(keyTarget(press("ArrowLeft"), 0, 3, "horizontal")).toBe(2);
    expect(keyTarget(press("ArrowRight"), 2, 3, "horizontal")).toBe(0);
    expect(keyTarget(press("Home"), 2, 3, "horizontal")).toBe(0);
    expect(keyTarget(press("End"), 0, 3, "horizontal")).toBe(2);
  });

  test("radio groups take both arrow pairs, tabs only Left and Right", () => {
    expect(keyTarget(press("ArrowDown"), 0, 4, "both")).toBe(1);
    expect(keyTarget(press("ArrowUp"), 0, 4, "both")).toBe(3);
    expect(keyTarget(press("ArrowRight"), 0, 4, "both")).toBe(1);
    expect(keyTarget(press("ArrowDown"), 0, 3, "horizontal")).toBeUndefined();
  });

  test("Left and Right follow the writing direction", () => {
    expect(keyTarget(press("ArrowLeft"), 0, 3, "horizontal", true)).toBe(1);
  });

  test("a key with a modifier stays the browser's", () => {
    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
      expect(keyTarget(press("ArrowLeft", { [modifier]: true }), 1, 3, "horizontal")).toBeUndefined();
    }
  });
});

describe("language tab state", () => {
  test("each language shows its own state", () => {
    expect(languageDemos.map((language) => language.status)).toEqual(["Published", "Draft", "Out of date"]);
  });
});

describe("copy feedback", () => {
  test("success and refusal have distinct visible text", () => {
    expect(copyFeedback(true)).toMatchObject({ text: "Copied", label: "Copied" });
    expect(copyFeedback(false)).toMatchObject({ text: "Copy failed", label: "Copy failed" });
  });
});
