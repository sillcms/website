import { bool, buttonFrom, roving } from "./demo-controls";

export type AgentRole = "contributor" | "editor";
export type AgentCall = {
  tool: string;
  args: string;
  result: string;
  pass: boolean;
  review?: boolean;
};

const openingCalls: AgentCall[] = [
  { tool: "create_entry", args: 'en · "Release notes, January"', result: "draft created", pass: true },
  { tool: "create_entry", args: 'fr · "Notes de version, janvier"', result: "draft created, same translation group", pass: true },
  { tool: "set_entry_terms", args: "category · Releases", result: "tagged 2 entries", pass: true },
];

export function publishCall(role: AgentRole): AgentCall {
  return role === "editor"
    ? { tool: "publish_entry", args: "en, fr", result: "published · purged 4 cache tags", pass: true }
    : { tool: "publish_entry", args: "en, fr", result: "403 · contributors can’t publish", pass: false };
}

export const reviewCall: AgentCall = {
  tool: "submit_entry_for_review",
  args: "en, fr",
  result: "sent for review · an editor publishes",
  pass: true,
  review: true,
};

// The markup always carries all five contributor calls, so hiding the review
// call for an editor cannot change the terminal's height.
export function callsForRole(role: AgentRole): AgentCall[] {
  return [...openingCalls, publishCall(role), ...(role === "editor" ? [] : [reviewCall])];
}

export function replyForRole(role: AgentRole): string {
  return role === "editor"
    ? "Done: both notes are live in en and fr, tagged Releases."
    : "Drafted both. Contributors can’t publish, so I sent them to an editor.";
}

export function doneStep(role: AgentRole): number {
  return callsForRole(role).length * 2 + 1;
}

export function callVisibility(index: number, step: number): { shown: boolean; done: boolean } {
  return { shown: step >= index * 2 + 1, done: step >= index * 2 + 2 };
}

export function roleIndex(role: AgentRole): 0 | 1 {
  return role === "editor" ? 1 : 0;
}

type SessionState = { role: AgentRole; step: number };

// When each step of a replay shows, in milliseconds. The replay that starts by
// itself has to end within five seconds, the typed reply (1.4 s) included,
// because nothing pauses it.
export function replayTimes(role: AgentRole, startedByVisitor: boolean): number[] {
  const pace = startedByVisitor ? 1 : 0.5;
  const times = [500];
  let time = 1600;
  for (let step = 1; step <= doneStep(role); step += 1) {
    times.push(time);
    time += step % 2 ? 750 : 250;
  }
  return times.map((ms) => Math.round(ms * pace));
}

function render(root: HTMLElement, state: SessionState) {
  root.dataset.roleIndex = String(roleIndex(state.role));
  const calls = callsForRole(state.role);
  const rows = Array.from(root.querySelectorAll<HTMLElement>("[data-call]"));
  rows.forEach((row, index) => {
    const call = calls[index];
    const visibility = callVisibility(index, state.step);
    const inRole = Boolean(call);
    const publish = index === 3 ? publishCall(state.role) : call;
    row.dataset.ok = bool(publish?.pass ?? true);
    row.dataset.vis = bool(inRole && visibility.shown);
    row.dataset.run = bool(inRole && visibility.shown && !visibility.done);
    row.dataset.roleHidden = bool(!inRole);
    const mark = row.querySelector<HTMLElement>("[data-mark]");
    const result = row.querySelector<HTMLElement>("[data-result]");
    if (mark) mark.textContent = inRole && visibility.done ? ((publish?.pass ?? true) ? "✓" : "✕") : "";
    if (result && publish) result.textContent = publish.result;
  });
  const user = root.querySelector<HTMLElement>("[data-agent-user]");
  const thinking = root.querySelector<HTMLElement>("[data-agent-thinking]");
  if (user) user.dataset.vis = bool(state.step >= 0);
  if (thinking) thinking.dataset.vis = bool(state.step === 0);
  const finished = state.step >= doneStep(state.role);
  for (const reply of Array.from(root.querySelectorAll<HTMLElement>("[data-agent-reply]"))) {
    const mine = reply.dataset.agentReply === state.role;
    reply.dataset.vis = bool(finished && mine);
  }
  const options = Array.from(root.querySelectorAll<HTMLElement>("[data-agent-role]"));
  for (const option of options) {
    const checked = option.dataset.agentRole === state.role;
    option.setAttribute("aria-checked", bool(checked));
    option.classList.toggle("is-on", checked);
  }
  return finished;
}

export function initAgentSessions(scope: ParentNode = document) {
  for (const root of Array.from(scope.querySelectorAll<HTMLElement>("[data-agent-session]"))) {
    if (root.dataset.agentReady === "true") continue;
    root.dataset.agentReady = "true";
    const group = root.querySelector<HTMLElement>("[data-agent-roles]");
    group?.setAttribute("role", "radiogroup");
    group?.setAttribute("aria-label", "Role of the agent's token");
    const options = Array.from(root.querySelectorAll<HTMLElement>("[data-agent-role]")).map((span) => {
      const button = buttonFrom(span);
      button.setAttribute("role", "radio");
      return button;
    });
    const live = root.querySelector<HTMLElement>("[data-agent-live]");
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let state: SessionState = { role: "contributor", step: Number.POSITIVE_INFINITY };
    let timers: number[] = [];
    let played = false;

    const stop = () => {
      for (const timer of timers) window.clearTimeout(timer);
      timers = [];
    };
    const finish = () => {
      stop();
      state = { ...state, step: Number.POSITIVE_INFINITY };
      render(root, state);
    };
    const announce = () => {
      if (live) live.textContent = `${state.role === "editor" ? "Editor" : "Contributor"} session finished. ${replyForRole(state.role)}`;
    };
    const play = (startedByVisitor = false) => {
      stop();
      if (motion?.matches) {
        finish();
        if (startedByVisitor) announce();
        return;
      }
      state = { ...state, step: -1 };
      root.dataset.chatLive = "true";
      render(root, state);
      replayTimes(state.role, startedByVisitor).forEach((ms, step) => {
        timers.push(window.setTimeout(() => {
          state = { ...state, step };
          if (render(root, state) && startedByVisitor) announce();
        }, ms));
      });
    };
    const choose = (index: number) => {
      const role: AgentRole = index === 1 ? "editor" : "contributor";
      if (role === state.role) return;
      state = { ...state, role };
      render(root, state);
      play(true);
    };
    roving(options, 0, { axis: "both", onSelect: choose });

    render(root, state);
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver((entries) => {
        if (played || !entries.some((entry) => entry.isIntersecting)) return;
        played = true;
        observer.disconnect();
        play();
      }, { threshold: 0.25 });
      observer.observe(root);
    } else if (!played) {
      played = true;
      play();
    }
    motion?.addEventListener?.("change", () => {
      if (motion.matches) finish();
    });
  }
}
