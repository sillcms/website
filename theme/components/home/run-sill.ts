import { bool, buttonFrom } from "./demo-controls";

export type CopyFeedback = {
  ok: boolean;
  text: "Copied" | "Copy failed";
  label: "Copied" | "Copy failed" | "Copy the command";
};

export function copyFeedback(ok: boolean): CopyFeedback {
  return ok
    ? { ok, text: "Copied", label: "Copied" }
    : { ok, text: "Copy failed", label: "Copy failed" };
}

export const copyReset: CopyFeedback = { ok: false, text: "Copy failed", label: "Copy the command" };

function show(button: HTMLButtonElement, status: HTMLElement | null, feedback: CopyFeedback, visible: boolean) {
  button.dataset.copied = bool(visible && feedback.ok);
  button.dataset.failed = bool(visible && !feedback.ok);
  button.setAttribute("aria-label", visible ? feedback.label : "Copy the command");
  if (status) {
    status.textContent = visible ? feedback.text : "";
    status.dataset.vis = bool(visible);
  }
}

export function initRunSillCopies(scope: ParentNode = document) {
  for (const root of Array.from(scope.querySelectorAll<HTMLElement>("[data-run-sill]"))) {
    if (root.dataset.runReady === "true") continue;
    root.dataset.runReady = "true";
    const live = root.querySelector<HTMLElement>("[data-run-live]");
    for (const strip of Array.from(root.querySelectorAll<HTMLElement>("[data-run-command]"))) {
      const placeholder = strip.querySelector<HTMLElement>("[data-copy-button]");
      const command = strip.querySelector<HTMLElement>("[data-command-text]")?.textContent?.trim();
      if (!placeholder || !command) continue;
      const button = buttonFrom(placeholder);
      const status = strip.querySelector<HTMLElement>("[data-copy-status]");
      let timer = 0;
      button.removeAttribute("aria-hidden");
      button.setAttribute("aria-label", "Copy the command");
      button.addEventListener("click", async () => {
        let ok = false;
        try {
          if (!navigator.clipboard) throw new Error("clipboard unavailable");
          await navigator.clipboard.writeText(command);
          ok = true;
        } catch {
          ok = false;
        }
        const feedback = copyFeedback(ok);
        show(button, status, feedback, true);
        if (live) live.textContent = feedback.text;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          show(button, status, copyReset, false);
        }, 1600);
      });
    }
  }
}
