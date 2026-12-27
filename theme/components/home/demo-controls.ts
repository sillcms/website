// Small DOM helpers shared by the home page demos. The server draws the
// pictures as spans; the script swaps those spans for same-sized buttons only
// when it can wire them up, so nothing focusable is dead without JavaScript.
export function buttonFrom(span: Element): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  for (const attribute of Array.from(span.attributes)) button.setAttribute(attribute.name, attribute.value);
  while (span.firstChild) button.appendChild(span.firstChild);
  span.replaceWith(button);
  return button;
}

export function bool(value: boolean): "true" | "false" {
  return value ? "true" : "false";
}

export type RovingKeys = {
  // Radio groups move with both arrow pairs, a row of tabs only with Left and Right.
  axis: "both" | "horizontal";
  onSelect: (index: number) => void;
};

type Key = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

// The item a key press moves to, or undefined when the key isn't ours. Keys
// with a modifier belong to the browser: Alt+Left is Back on Windows.
export function keyTarget(event: Key, index: number, length: number, axis: RovingKeys["axis"], rtl = false): number | undefined {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return undefined;
  const next = (index + 1) % length;
  const previous = (index - 1 + length) % length;
  switch (event.key) {
    case "ArrowRight": return rtl ? previous : next;
    case "ArrowLeft": return rtl ? next : previous;
    case "ArrowDown": return axis === "both" ? next : undefined;
    case "ArrowUp": return axis === "both" ? previous : undefined;
    case "Home": return 0;
    case "End": return length - 1;
    default: return undefined;
  }
}

// Radio groups and tabs share the same movement: selection follows focus and
// only the selected item is a tab stop.
export function roving(items: HTMLElement[], initial: number, options: RovingKeys) {
  const update = (selected: number) => {
    items.forEach((item, index) => {
      item.tabIndex = index === selected ? 0 : -1;
    });
  };
  items.forEach((item, index) => {
    item.addEventListener("click", () => {
      update(index);
      options.onSelect(index);
    });
    item.addEventListener("keydown", (event) => {
      const target = keyTarget(event, index, items.length, options.axis, getComputedStyle(item).direction === "rtl");
      if (target === undefined) return;
      event.preventDefault();
      update(target);
      items[target]?.focus();
      options.onSelect(target);
    });
  });
  update(initial);
  return { update };
}
