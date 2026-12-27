import { bool, buttonFrom, roving } from "./demo-controls";

export type LanguageDemo = {
  code: string;
  name: string;
  colorClass: string;
  title: string;
  path: string;
  status: string;
  note: string;
  link: string;
};

export const languageDemos: LanguageDemo[] = [
  { code: "EN", name: "English source", colorClass: "ltab-en", title: "Release notes, December", path: "/en/release-notes-december", status: "Published", note: "The source of this translation group.", link: '<link rel="alternate" hreflang="en" href="/en/release-notes-december">' },
  { code: "FR", name: "Français", colorClass: "ltab-fr", title: "Notes de version, décembre", path: "/fr/notes-de-version-decembre", status: "Draft", note: "Being translated. Not public yet.", link: '<link rel="alternate" hreflang="fr" href="/fr/notes-de-version-decembre">' },
  { code: "DE", name: "Deutsch", colorClass: "ltab-de", title: "Versionshinweise, Dezember", path: "/de/versionshinweise-dezember", status: "Out of date", note: "The English source changed after this was translated.", link: '<link rel="alternate" hreflang="de" href="/de/versionshinweise-dezember">' },
];

export function wrapIndex(index: number, length: number): number {
  return (index + length) % length;
}

function render(root: HTMLElement, selected: number, announceResult = true) {
  const language = languageDemos[selected];
  if (!language) return;
  const tabs = Array.from(root.querySelectorAll<HTMLElement>("[data-language-tab]"));
  const panels = Array.from(root.querySelectorAll<HTMLElement>("[data-language-panel]"));
  tabs.forEach((tab, index) => {
    tab.setAttribute("aria-selected", bool(index === selected));
    tab.classList.toggle("is-on", index === selected);
  });
  panels.forEach((panel, index) => {
    if (index === selected) panel.removeAttribute("hidden");
    else panel.setAttribute("hidden", "until-found");
  });
  const panel = root.querySelector<HTMLElement>("[data-language-panel-shell]");
  if (panel) panel.dataset.lang = language.code.toLowerCase();
  const live = root.querySelector<HTMLElement>("[data-language-live]");
  if (live && announceResult) live.textContent = `${language.name}: ${language.title}, ${language.status}.`;
}

export function initLanguageDemos(scope: ParentNode = document) {
  for (const root of Array.from(scope.querySelectorAll<HTMLElement>("[data-language-demo]"))) {
    if (root.dataset.languageReady === "true") continue;
    root.dataset.languageReady = "true";
    let selected = 0;
    const list = root.querySelector<HTMLElement>("[data-language-tabs]");
    list?.setAttribute("role", "tablist");
    list?.setAttribute("aria-label", "Translations of one entry");
    const tabs = Array.from(root.querySelectorAll<HTMLElement>("[data-language-tab]")).map((span, index) => {
      const button = buttonFrom(span);
      const language = languageDemos[index];
      button.setAttribute("role", "tab");
      if (language) button.setAttribute("aria-label", `${language.code} ${language.name}`);
      const panel = root.querySelector<HTMLElement>(`[data-language-panel="${index}"]`);
      if (panel?.id) button.setAttribute("aria-controls", panel.id);
      return button;
    });
    const rovingKeys = roving(tabs, selected, {
      onSelect(index) {
        selected = wrapIndex(index, languageDemos.length);
        render(root, selected);
      },
    });
    const panels = Array.from(root.querySelectorAll<HTMLElement>("[data-language-panel]"));
    panels.forEach((panel, index) => {
      panel.setAttribute("role", "tabpanel");
      const id = tabs[index]?.id;
      if (id) panel.setAttribute("aria-labelledby", id);
      panel.addEventListener("beforematch", () => {
        selected = index;
        rovingKeys.update(index);
        render(root, selected);
      });
    });
    render(root, selected, false);
  }
}
