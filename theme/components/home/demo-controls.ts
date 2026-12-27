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
  vertical?: boolean;
  onSelect: (index: number) => void;
};

// Radio groups and tabs share the same arrow-key movement: selection follows
// focus, Home and End go to the ends, and only the selected item is a tab stop.
export function roving(items: HTMLElement[], initial: number, options: RovingKeys) {
  let selected = initial;
  const update = (next: number) => {
    selected = next;
    items.forEach((item, index) => {
      item.tabIndex = index === selected ? 0 : -1;
    });
  };
  const pick = (index: number) => {
    const wrapped = (index + items.length) % items.length;
    update(wrapped);
    items[wrapped]?.focus();
    options.onSelect(wrapped);
  };
  items.forEach((item, index) => {
    item.addEventListener("click", () => {
      update(index);
      options.onSelect(index);
    });
    item.addEventListener("keydown", (event) => {
      let forward = options.vertical ? "ArrowDown" : "ArrowRight";
      let back = options.vertical ? "ArrowUp" : "ArrowLeft";
      if (!options.vertical && getComputedStyle(item).direction === "rtl") [forward, back] = [back, forward];
      if (event.key === forward) {
        event.preventDefault();
        pick(index + 1);
      } else if (event.key === back) {
        event.preventDefault();
        pick(index - 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        pick(0);
      } else if (event.key === "End") {
        event.preventDefault();
        pick(items.length - 1);
      }
    });
  });
  update(initial);
  return { update };
}
