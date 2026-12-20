import type { ThemeTokens } from "../../lib/theme";

// Ink on cream with one violet accent, from the site kit. Every text pair here
// meets WCAG AA (4.5:1): ink 14.7, muted 5.2 on cream, white on violet 6.0.
// The design is light only, so Layout.astro pins the light scheme. The dark set
// exists because the token contract needs one, and passes AA as well.
export const tokens: ThemeTokens = {
  light: {
    bg: "#faf7f2",
    surface: "#ffffff",
    text: "#241c4a",
    muted: "#6b6489",
    accent: "#6347e0",
    onAccent: "#ffffff",
    border: "#ddd9e1",
  },
  dark: {
    bg: "#1c1538",
    surface: "#241c4a",
    text: "#f3efff",
    muted: "#b8b0d6",
    accent: "#b9a6ff",
    onAccent: "#1c1538",
    border: "#3a3070",
  },
};
