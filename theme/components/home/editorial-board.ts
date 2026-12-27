import { bool, buttonFrom } from "./demo-controls";

export type BoardView = {
  approved: boolean;
  reviewCount: number;
  publishedCount: number;
  note: string;
  reviewOpen: boolean;
  publishedOpen: boolean;
};

// The two board states are small enough to derive completely from the card's
// state. That keeps Undo an exact inverse of Approve, including the counts.
export function boardView(approved: boolean): BoardView {
  return {
    approved,
    reviewCount: approved ? 1 : 2,
    publishedCount: approved ? 2 : 1,
    note: approved ? "Nothing waiting on you" : "1 review waiting on you",
    reviewOpen: !approved,
    publishedOpen: approved,
  };
}

export function boardAnnouncement(view: BoardView): string {
  return view.approved
    ? "Release notes, January moved to Published. Nothing waiting on you"
    : "Release notes, January moved back to In review. 1 review waiting on you";
}

function render(root: HTMLElement, view: BoardView) {
  const reviewSlot = root.querySelector<HTMLElement>("[data-board-review-slot]");
  const publishedSlot = root.querySelector<HTMLElement>("[data-board-published-slot]");
  for (const [slot, open] of [[reviewSlot, view.reviewOpen], [publishedSlot, view.publishedOpen]] as const) {
    if (!slot) continue;
    slot.dataset.open = bool(open);
    slot.setAttribute("aria-hidden", bool(!open));
  }
  const reviewCount = root.querySelector<HTMLElement>("[data-board-review-count]");
  const publishedCount = root.querySelector<HTMLElement>("[data-board-published-count]");
  const note = root.querySelector<HTMLElement>("[data-board-note]");
  if (reviewCount) reviewCount.textContent = String(view.reviewCount);
  if (publishedCount) publishedCount.textContent = String(view.publishedCount);
  if (note) note.textContent = view.note;
  const approve = root.querySelector<HTMLButtonElement>("[data-board-action='approve']");
  const undo = root.querySelector<HTMLButtonElement>("[data-board-action='undo']");
  if (approve) approve.tabIndex = view.approved ? -1 : 0;
  if (undo) undo.tabIndex = view.approved ? 0 : -1;
}

export function initEditorialBoards(scope: ParentNode = document) {
  for (const root of Array.from(scope.querySelectorAll<HTMLElement>("[data-editorial-board]"))) {
    if (root.dataset.boardReady === "true") continue;
    root.dataset.boardReady = "true";
    const approveSpan = root.querySelector<HTMLElement>("[data-board-action='approve']");
    const undoSpan = root.querySelector<HTMLElement>("[data-board-action='undo']");
    if (!approveSpan || !undoSpan) continue;
    const approve = buttonFrom(approveSpan);
    const undo = buttonFrom(undoSpan);
    const live = root.querySelector<HTMLElement>("[data-board-live]");
    let approved = false;

    const apply = (next: boolean, focus: HTMLButtonElement) => {
      approved = next;
      const view = boardView(approved);
      render(root, view);
      if (live) live.textContent = boardAnnouncement(view);
      focus.focus();
    };
    approve.addEventListener("click", () => apply(true, undo));
    undo.addEventListener("click", () => apply(false, approve));
    render(root, boardView(false));
  }
}
