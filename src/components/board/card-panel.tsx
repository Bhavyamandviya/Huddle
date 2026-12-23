"use client";

import { useEffect, useRef, useState } from "react";
import { AI_MENTION, COLUMNS, type Card, type ColumnId, type EditableField, type Member } from "@/shared/protocol";
import type { BoardState, useBoard } from "./use-board";
import { AiMark, ago, initials } from "./bits";

type Api = ReturnType<typeof useBoard>["api"];

export function CardPanel({
  card,
  state,
  ai,
  api,
  onClose,
  onSelect,
}: {
  card: Card;
  state: BoardState;
  ai?: Member;
  api: Api;
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  // A clock in state keeps render pure; it also expires the "is typing" hints.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 700);
    return () => clearInterval(t);
  }, []);

  const aiWriting = ai?.focusCardId === card.id && Boolean(ai.status?.startsWith("Drafting"));
  const aiBusyHere = ai?.focusCardId === card.id;
  const conflicts = state.conflicts.filter((c) => c.cardA === card.id || c.cardB === card.id);
  const typing = (field: EditableField) => {
    const r = state.remoteEdit[`${card.id}:${field}`];
    return r && now - r.at < 2500 ? r.by : null;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <select
          value={card.col}
          onChange={(e) => {
            const col = e.target.value as ColumnId;
            const inCol = Object.values(state.cards).filter((c) => c.col === col && c.id !== card.id);
            api.move(card.id, col, Math.max(0, ...inCol.map((c) => c.position)) + 1);
          }}
          aria-label="Column"
          className="rounded-md border border-line bg-panel-2 px-2 py-1 text-xs text-muted outline-none"
        >
          {COLUMNS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <span className="truncate text-[11px] text-faint">
          edited by {card.updatedBy || "someone"} · {ago(card.updatedAt)}
        </span>
        <button
          onClick={() => {
            if (confirm(`Delete "${card.title}" for everyone?`)) {
              api.remove(card.id);
              onClose();
            }
          }}
          className="ml-auto rounded-md px-2 py-1 text-xs text-faint transition hover:bg-bad/10 hover:text-bad"
        >
          Delete
        </button>
        <button onClick={onClose} className="rounded-md px-2 py-1 text-xs text-muted transition hover:bg-panel-2" aria-label="Close card">
          ✕
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {conflicts.map((c) => {
          const otherId = c.cardA === card.id ? c.cardB : c.cardA;
          return (
            <div key={c.id} className="mt-3 rounded-lg border border-bad/30 bg-bad/[0.06] p-3 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-bad">
                <AiMark className="size-3" /> Conflicts with{" "}
                <button className="underline decoration-bad/40 underline-offset-2" onClick={() => onSelect(otherId)}>
                  {state.cards[otherId]?.title ?? "another card"}
                </button>
              </p>
              <p className="mt-1 text-muted">{c.summary}</p>
              <button onClick={() => api.resolveConflict(c.id)} className="mt-2 text-[11px] text-faint hover:text-ink">
                Mark resolved
              </button>
            </div>
          );
        })}

        <Field label="Title" hint={typing("title")}>
          <input
            value={card.title}
            onChange={(e) => api.edit(card.id, "title", e.target.value)}
            maxLength={140}
            className="w-full bg-transparent text-lg font-semibold outline-none placeholder:text-faint"
            placeholder="Untitled spec"
          />
        </Field>

        <Field label="Spec" hint={typing("body")}>
          <textarea
            value={card.body}
            onChange={(e) => api.edit(card.id, "body", e.target.value)}
            rows={4}
            maxLength={4000}
            placeholder="What can users do? What limits apply? Who is it for?"
            className="w-full resize-none bg-transparent text-sm leading-relaxed text-ink/90 outline-none [field-sizing:content] placeholder:text-faint"
          />
        </Field>

        <Field
          label="Acceptance criteria"
          hint={aiWriting ? "AI writing…" : typing("criteria")}
          ai={aiWriting}
          action={
            <button
              onClick={() => api.draftCriteria(card.id)}
              disabled={aiBusyHere}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-accent/30 bg-accent/5 px-2 py-1 text-[11px] font-medium text-accent transition hover:bg-accent/10 disabled:opacity-40"
            >
              <AiMark className="size-3" /> {card.criteria.trim() ? "Redraft with AI" : "Draft criteria"}
            </button>
          }
        >
          {aiWriting ? (
            <div className="ai-caret whitespace-pre-wrap text-sm leading-relaxed text-ink/90">{card.criteria}</div>
          ) : (
            <textarea
              value={card.criteria}
              onChange={(e) => api.edit(card.id, "criteria", e.target.value)}
              rows={3}
              maxLength={4000}
              placeholder="- Given …, when …, then …"
              className="w-full resize-none bg-transparent text-sm leading-relaxed text-ink/90 outline-none [field-sizing:content] placeholder:text-faint"
            />
          )}
        </Field>

        <Thread card={card} state={state} api={api} />
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  ai,
  action,
  children,
}: {
  label: string;
  hint?: string | null;
  ai?: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`mt-3 rounded-lg border px-3 py-2.5 transition focus-within:border-line-strong ${
        ai ? "border-accent/40 bg-accent/[0.03]" : "border-line"
      }`}
    >
      <div className="mb-1 flex min-h-6 items-center gap-2">
        <span className="whitespace-nowrap text-[11px] font-medium uppercase tracking-wider text-faint">{label}</span>
        {hint && <span className={`truncate text-[11px] ${ai ? "text-accent" : "text-warn"} animate-pulse`}>{ai ? hint : `${hint} is typing…`}</span>}
        <span className="ml-auto shrink-0">{action}</span>
      </div>
      {children}
    </div>
  );
}

function Thread({ card, state, api }: { card: Card; state: BoardState; api: Api }) {
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const comments = state.comments.filter((c) => c.cardId === card.id);
  const streaming = Object.values(state.streaming).filter((c) => c.cardId === card.id);
  const count = comments.length + streaming.length;
  const lastBody = streaming[0]?.body;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [count, lastBody]);

  const send = async (text = draft) => {
    if (!text.trim()) return;
    if (await api.comment(card.id, text.trim())) setDraft("");
  };

  return (
    <section className="mt-5">
      <h3 className="text-[11px] font-medium uppercase tracking-wider text-faint">Discussion</h3>
      <ul className="mt-2 space-y-3">
        {[...comments, ...streaming].map((c) => (
          <li key={c.id} className="flex gap-2.5">
            {c.isAi ? (
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent/15">
                <AiMark className="size-3.5" />
              </span>
            ) : (
              <span
                className="grid size-6 shrink-0 place-items-center rounded-full text-[9px] font-semibold text-bg"
                style={{ background: c.authorColor }}
              >
                {initials(c.author)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[11px]">
                <span className={`font-medium ${c.isAi ? "text-accent" : "text-ink"}`}>{c.author}</span>
                <span className="ml-2 text-faint">{ago(c.createdAt)}</span>
              </p>
              <p
                className={`mt-0.5 whitespace-pre-wrap text-sm text-ink/90 ${
                  "done" in c && !(c as { done: boolean }).done ? "ai-caret" : ""
                }`}
              >
                {c.body ? <Mentions text={c.body} /> : <span className="text-faint">thinking…</span>}
              </p>
            </div>
          </li>
        ))}
        {count === 0 && <li className="text-xs text-faint">No comments yet. Mention @ai to ask Huddle AI.</li>}
      </ul>
      <div ref={endRef} />
      <div className="mt-3 rounded-lg border border-line bg-bg/50 focus-within:border-line-strong">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          rows={2}
          placeholder="Comment, or @ai to ask the AI teammate"
          aria-label="New comment"
          className="w-full resize-none bg-transparent px-3 py-2 text-sm outline-none placeholder:text-faint"
        />
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-2 py-1.5">
          {["@ai what's missing from this spec?", "@ai any conflicts with this card?"].map((q) => (
            <button
              key={q}
              onClick={() => void send(q)}
              className="rounded-md bg-accent/5 px-2 py-0.5 text-[11px] text-accent/90 transition hover:bg-accent/10"
            >
              {q.replace("@ai ", "")}
            </button>
          ))}
          <button
            onClick={() => void send()}
            disabled={!draft.trim()}
            className="ml-auto rounded-md bg-ink/90 px-2.5 py-1 text-[11px] font-semibold text-bg disabled:opacity-30"
          >
            {AI_MENTION.test(draft) ? "Ask AI" : "Send"}
          </button>
        </div>
      </div>
    </section>
  );
}

function Mentions({ text }: { text: string }) {
  const parts = text.split(/(@(?:ai|huddle)\b)/gi);
  return (
    <>
      {parts.map((p, i) =>
        /^@(ai|huddle)$/i.test(p) ? (
          <span key={i} className="rounded bg-accent/10 px-1 font-mono text-[12px] text-accent">
            {p}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}
