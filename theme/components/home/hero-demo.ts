import { bool, buttonFrom, roving } from "./demo-controls";

export type HeroEntry = {
  id: string;
  title: string;
  lang: string;
  status: string;
  tags: string[];
  pages: string[];
};

export const entries: HeroEntry[] = [
  { id: "e41", title: "Release notes, December", lang: "en", status: "Published", tags: ["entry:41", "list:post:en"], pages: ["/en/release-notes-december", "/en/blog", "/en"] },
  { id: "e42", title: "Notes de version, décembre", lang: "fr", status: "Draft", tags: ["entry:42", "list:post:fr"], pages: ["/fr/notes-de-version-decembre", "/fr/blog"] },
  { id: "e7", title: "About us", lang: "en", status: "Published", tags: ["entry:7"], pages: ["/en/about"] },
  { id: "e58", title: "Spring opening hours", lang: "en", status: "Scheduled", tags: ["entry:58", "menu:main:en"], pages: ["/en/spring-opening-hours", "/en", "/en/about", "/en/blog", "/en/release-notes-december", "/en/contact"] },
];

export const pages = [
  "/en", "/en/blog", "/en/release-notes-december", "/en/about", "/en/spring-opening-hours", "/en/contact",
  "/fr", "/fr/blog", "/fr/notes-de-version-decembre", "/de", "/de/blog", "/de/versionshinweise-dezember",
];

export type TilePhase = "cached" | "purged" | "fresh";
export type Toast = { key: string; phase: "entering" | "shown" | "leaving"; title: string; desc: string };
export type HeroState = {
  selected: string;
  statuses: Record<string, string>;
  pageState: Record<string, TilePhase>;
  pageRuns: Record<string, number>;
  step: number;
  stepRun: number;
  seq: number;
  toasts: Toast[];
};

// The server-side picture is the finished December publish: the first entry
// is published, every workflow node is lit and its three pages are purged.
export function initialHeroState(): HeroState {
  const first = entryById("e41");
  return {
    selected: first.id,
    statuses: Object.fromEntries(entries.map((entry) => [entry.id, entry.status])),
    pageState: Object.fromEntries(first.pages.map((page) => [page, "purged" as const])),
    pageRuns: {},
    step: 5,
    stepRun: 0,
    seq: 0,
    toasts: [],
  };
}

export function entryById(id: string): HeroEntry {
  const entry = entries.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`unknown hero entry ${id}`);
  return entry;
}

export function selectEntry(state: HeroState, id: string): HeroState {
  entryById(id);
  return { ...state, selected: id };
}

export function keptCount(state: HeroState): number {
  return pages.filter((page) => (state.pageState[page] ?? "cached") === "cached").length;
}

function toastFor(entry: HeroEntry, key: string): Toast {
  const count = entry.pages.length;
  return {
    key,
    phase: "entering",
    title: `Published “${entry.title}”`,
    desc: `purged ${count} ${count === 1 ? "page" : "pages"} · ${entry.tags.join(" ")}`,
  };
}

// The opening picture's purged pages belong to no run, so the first publish
// puts them back in the cache. A run reserves its paths before its timers land. When two runs overlap, a
// later run owns the shared paths and stale timers from the earlier one are
// ignored instead of putting a tile back into an old state.
export function startPublish(state: HeroState, id = state.selected): HeroState {
  const entry = entryById(id);
  const run = state.seq + 1;
  const pageRuns = { ...state.pageRuns };
  const pageState = Object.fromEntries(Object.entries(state.pageState).filter(([page]) => state.pageRuns[page]));
  for (const page of entry.pages) pageRuns[page] = run;
  return {
    ...state,
    pageState,
    seq: run,
    step: 1,
    stepRun: run,
    statuses: { ...state.statuses, [entry.id]: "Published" },
    pageRuns,
    toasts: [toastFor(entry, `t${run}`), ...state.toasts].slice(0, 4),
  };
}

export function publishStep(state: HeroState, run: number, step: number): HeroState {
  return state.stepRun === run ? { ...state, step } : state;
}

export function publishPages(state: HeroState, run: number, entryId: string, phase: "purged" | "fresh" | "settle"): HeroState {
  const entry = entryById(entryId);
  const pageState = { ...state.pageState };
  let changed = false;
  for (const page of entry.pages) {
    if (state.pageRuns[page] !== run) continue;
    if (phase === "purged") {
      pageState[page] = "purged";
      changed = true;
    } else if (phase === "fresh" && pageState[page] === "purged") {
      pageState[page] = "fresh";
      changed = true;
    } else if (phase === "settle" && pageState[page] === "fresh") {
      delete pageState[page];
      changed = true;
    }
  }
  return changed ? { ...state, pageState } : state;
}

// Reduced motion: one publish straight to its finished picture, which stays.
export function finishPublish(state: HeroState, id = state.selected): HeroState {
  const started = startPublish(state, id);
  return {
    ...started,
    step: 5,
    pageRuns: {},
    pageState: Object.fromEntries(entryById(id).pages.map((page) => [page, "purged" as const])),
    toasts: started.toasts.map((toast) => ({ ...toast, phase: "shown" as const })),
  };
}

export function toastPhase(state: HeroState, key: string, phase: Toast["phase"]): HeroState {
  return {
    ...state,
    toasts: state.toasts.map((toast) => (toast.key === key ? { ...toast, phase } : toast)),
  };
}

export function removeToast(state: HeroState, key: string): HeroState {
  return { ...state, toasts: state.toasts.filter((toast) => toast.key !== key) };
}

function render(root: HTMLElement, state: HeroState) {
  const selected = entryById(state.selected);
  const radios = Array.from(root.querySelectorAll<HTMLElement>("[data-hero-entry]"));
  for (const radio of radios) {
    const id = radio.dataset.heroEntry ?? "";
    const entry = entryById(id);
    radio.setAttribute("aria-checked", bool(id === state.selected));
    radio.dataset.checked = bool(id === state.selected);
    const badge = radio.querySelector<HTMLElement>("[data-entry-status]");
    if (badge) {
      const status = state.statuses[entry.id] ?? entry.status;
      badge.textContent = status;
      badge.dataset.status = status;
      radio.setAttribute("aria-label", `${entry.title}, ${entry.lang}, ${status}`);
    }
  }
  const tags = root.querySelector<HTMLElement>("[data-hero-tags]");
  if (tags) {
    tags.replaceChildren();
    for (const tag of selected.tags) {
      const chip = document.createElement("span");
      chip.className = "demo-tag";
      chip.textContent = tag;
      tags.appendChild(chip);
    }
  }
  const count = root.querySelector<HTMLElement>("[data-hero-kept]");
  if (count) count.textContent = String(keptCount(state));
  for (const node of Array.from(root.querySelectorAll<HTMLElement>("[data-node]"))) {
    const index = Number(node.dataset.node);
    node.dataset.on = bool(state.step > index);
    node.dataset.current = bool(state.step === index + 1);
  }
  for (const tile of Array.from(root.querySelectorAll<HTMLElement>("[data-page]"))) {
    const page = tile.dataset.page ?? "";
    const phase = state.pageState[page] ?? "cached";
    tile.dataset.state = phase;
    const label = tile.querySelector<HTMLElement>("[data-tile-state]");
    if (label) label.textContent = phase === "fresh" ? "fresh render" : phase;
  }
  renderToasts(root, state.toasts);
}

function renderToasts(root: HTMLElement, toasts: Toast[]) {
  const toaster = root.querySelector<HTMLElement>("[data-hero-toaster]");
  const template = root.querySelector<HTMLTemplateElement>("[data-hero-toast-template]");
  if (!toaster || !template) return;
  const live = toasts.filter((toast) => toast.phase !== "leaving");
  const wanted = new Map(toasts.map((toast) => [toast.key, toast]));
  for (const child of Array.from(toaster.querySelectorAll<HTMLElement>("[data-toast-key]"))) {
    if (!wanted.has(child.dataset.toastKey ?? "")) child.remove();
  }
  toasts.forEach((toast) => {
    let element = toaster.querySelector<HTMLElement>(`[data-toast-key="${toast.key}"]`);
    if (!element) {
      const fragment = template.content.firstElementChild;
      if (!(fragment instanceof HTMLElement)) return;
      element = fragment.cloneNode(true) as HTMLElement;
      element.dataset.toastKey = toast.key;
      toaster.appendChild(element);
    }
    element.dataset.phase = toast.phase;
    element.dataset.index = String(Math.max(live.indexOf(toast), 0));
    element.dataset.hidden = bool(live.indexOf(toast) >= 3);
    const title = element.querySelector<HTMLElement>("[data-toast-title]");
    const desc = element.querySelector<HTMLElement>("[data-toast-desc]");
    if (title) title.textContent = toast.title;
    if (desc) desc.textContent = toast.desc;
  });
}

function announce(root: HTMLElement, toast: Toast | undefined) {
  const live = root.querySelector<HTMLElement>("[data-hero-live]");
  if (live && toast) live.textContent = `${toast.title}. ${toast.desc}`;
}

export function initHeroDemos(scope: ParentNode = document) {
  for (const root of Array.from(scope.querySelectorAll<HTMLElement>("[data-hero-demo]"))) {
    if (root.dataset.heroReady === "true") continue;
    root.dataset.heroReady = "true";
    let state = initialHeroState();

    const group = root.querySelector<HTMLElement>("[data-hero-entries]");
    group?.setAttribute("role", "radiogroup");
    group?.setAttribute("aria-label", "Entry to publish");
    const radios = Array.from(root.querySelectorAll<HTMLElement>("[data-hero-entry]")).map((span) => {
      const button = buttonFrom(span);
      button.setAttribute("role", "radio");
      return button;
    });
    roving(radios, 0, {
      axis: "both",
      onSelect(index) {
        const id = radios[index]?.dataset.heroEntry;
        if (!id || id === state.selected) return;
        state = selectEntry(state, id);
        render(root, state);
      },
    });

    const publishSpan = root.querySelector<HTMLElement>("[data-hero-publish]");
    const publish = publishSpan ? buttonFrom(publishSpan) : null;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    publish?.addEventListener("click", () => {
      const reduced = motion.matches;
      state = reduced ? finishPublish(state) : startPublish(state);
      const toast = state.toasts[0];
      render(root, state);
      announce(root, toast);
      const run = state.seq;
      const entryId = state.selected;
      const key = toast?.key ?? "";
      window.setTimeout(() => {
        state = toastPhase(state, key, "leaving");
        render(root, state);
        window.setTimeout(() => {
          state = removeToast(state, key);
          render(root, state);
        }, 320);
      }, 6000);
      if (reduced) return;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          state = toastPhase(state, key, "shown");
          render(root, state);
        });
      });
      window.setTimeout(() => {
        state = publishStep(state, run, 2);
        render(root, state);
      }, 220);
      window.setTimeout(() => {
        state = publishPages(state, run, entryId, "purged");
        state = publishStep(state, run, 3);
        render(root, state);
      }, 460);
      window.setTimeout(() => {
        state = publishPages(state, run, entryId, "fresh");
        state = publishStep(state, run, 4);
        render(root, state);
      }, 1100);
      window.setTimeout(() => {
        state = publishPages(state, run, entryId, "settle");
        state = publishStep(state, run, 0);
        render(root, state);
      }, 3400);
    });

    // The instructions replace the caption only now that they can be followed.
    for (const text of Array.from(root.querySelectorAll<HTMLElement>("[data-live-text]"))) text.textContent = text.dataset.liveText ?? "";
    render(root, state);
  }
}
