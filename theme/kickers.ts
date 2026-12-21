// The small label above a section heading ("Sill · Why Sill"), by the
// section's anchor id.
//
// Stopgap: Sill's page sections have no eyebrow field yet, so these words
// live here, in one place, instead of in the admin. When sections gain an
// eyebrow field this map goes away and the kicker comes from the section.
export const kickers: Record<string, string> = {
  // home
  ai: "AI, on your terms",
  why: "Why Sill",
  how: "How it works",
  editors: "For editors",
  agents: "Agents and MCP",
  languages: "Languages",
  "live-or-static": "Live or static",
  wordpress: "Coming from WordPress",
  run: "Get started",
  // features
  "g-write": "Writing and editing",
  "g-seo": "SEO and AI search",
  "g-deliver": "Publishing and delivery",
  "g-users": "Users and security",
  "g-dev": "Developers and agents",
  "f-compare": "Compared",
  "f-next": "Roadmap",
  // live or static
  "los-modes": "The two modes",
  "los-compare": "Side by side",
  "los-switch": "Switching later",
  // Sill and WordPress
  "wp-changes": "What changes",
  "wp-compare": "Side by side",
  "wp-fit": "An honest answer",
};

export function kickerFor(anchor: string): string {
  return kickers[anchor] ?? "";
}
