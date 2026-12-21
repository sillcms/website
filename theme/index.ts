import EntryComponent from "./singular.astro";
import LayoutComponent from "./Layout.astro";
import ListComponent from "./archive.astro";
import NotFoundComponent from "./404.astro";
import SearchComponent from "./search.astro";
import { looks } from "./pieces/styles";

export const meta = {
  key: "sill-site",
  name: "Sill site",
  description: "The Sill marketing site: ink on cream, one violet accent, and the split-flap cache board.",
};
export { tokens } from "./tokens";
// The looks an editor can pick per section (Settings, Style in the admin).
export const sectionStyles = looks;
export const Layout = LayoutComponent;
export const Entry = EntryComponent;
export const List = ListComponent;
export const Search = SearchComponent;
export const NotFound = NotFoundComponent;
