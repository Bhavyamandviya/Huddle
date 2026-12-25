"use client";

import { useEffect, useMemo, useState } from "react";
import type { Activity } from "@/shared/protocol";
import type { BoardState } from "./use-board";
import { AiMark, ago } from "./bits";

/** Re-running the AI on a card logs the same sentence again; show only the newest one (list is newest first). */
function latestAiLines(list: Activity[]) {
  const seen = new Set<string>();
  return list.filter((a) => {
    if (a.kind !== "ai") return true;
    if (seen.has(a.detail)) return false;
    seen.add(a.detail);
    return true;
  });
}

export function Sidebar({
  state,
  onSelect,
  onResolve,
}: {
  state: BoardState;
  onSelect: (id: string) => void;
  onResolve: (id: string) => void;
}) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);
  const ai = state.snapshot?.ai;
  const activity = useMemo(() => latestAiLines(state.activity), [state.activity]);
  const title = (id: string) => state.cards[id]?.title ?? "deleted card";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
      <div className="rounded-xl border border-accent/25 bg-accent/[0.04] p-4">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <AiMark className="size-4" /> Huddle AI
          <span className="ml-auto rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] font-normal text-muted">
            {ai?.mode === "claude" ? ai.model : "rule-based"}
          </span>
        </p>
        <p className="mt-2 text-xs leading-relaxed text-muted">
          {ai?.mode === "claude"
            ? "Claude is on this board. Open a card to have it draft acceptance criteria, @ai it in a thread, or move a card to In review and it will check every spec for contradictions."
            : "A rule-based teammate: templates and heuristics, not an LLM. It streams through the same realtime path Claude uses. Open a card and hit Draft criteria, or @ai it."}
        </p>
      </div>

      <h2 className="mt-6 flex items-center text-[11px] font-medium uppercase tracking-wider text-faint">
        Conflicts
        <span className="num ml-2 rounded bg-white/5 px-1.5 text-muted">{state.conflicts.length}</span>
      </h2>
      {state.conflicts.length === 0 ? (
        <p className="mt-2 text-xs text-faint">None open. Hit “Check conflicts”, or move a card to In review.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {state.conflicts.map((c) => (
            <li key={c.id} className="fade-up rounded-lg border border-bad/30 bg-bad/[0.05] p-3 text-xs">
              <p className="font-medium">
                <button className="hover:underline" onClick={() => onSelect(c.cardA)}>
                  {title(c.cardA)}
                </button>
                <span className="mx-1.5 text-bad">↔</span>
                <button className="hover:underline" onClick={() => onSelect(c.cardB)}>
                  {title(c.cardB)}
                </button>
              </p>
              <p className="mt-1 text-muted">{c.summary}</p>
              <button onClick={() => onResolve(c.id)} className="mt-1.5 text-[11px] text-faint hover:text-ink">
                Mark resolved
              </button>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mt-6 text-[11px] font-medium uppercase tracking-wider text-faint">Activity</h2>
      <ul className="mt-2 space-y-2.5">
        {activity.map((a) => (
          <li key={a.id} className="fade-up flex gap-2 text-xs">
            <span className="mt-1 size-2 shrink-0 rounded-full" style={{ background: a.actorColor }} />
            <p className="min-w-0 text-muted">
              <span className={a.actorColor === "#57ebd7" ? "text-accent" : "text-ink"}>{a.actor}</span> {a.detail}
              <span className="ml-1.5 text-faint">{ago(a.createdAt)}</span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
