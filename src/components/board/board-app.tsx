"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AI_ID, COLUMNS, type Card, type ColumnId, type Member } from "@/shared/protocol";
import { Logo } from "@/components/logo";
import { JoinDialog, useIdentity } from "./identity";
import { useBoard } from "./use-board";
import { REALTIME_IS_LOCAL } from "@/lib/realtime";
import { CardPanel } from "./card-panel";
import { Sidebar } from "./sidebar";
import { Avatar, AiMark, initials } from "./bits";

export function BoardApp({ boardId }: { boardId: string }) {
  const { me, suggestion, save } = useIdentity();
  const { state, api, toast } = useBoard(boardId, me);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Below lg there's no room for the side panel, so it opens over the board instead.
  const [panelOpen, setPanelOpen] = useState(false);
  const regionRef = useRef<HTMLDivElement>(null);

  const select = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      setPanelOpen(false);
      api.focus(id);
    },
    [api],
  );

  const ai = state.members.find((m) => m.id === AI_ID);
  const others = state.members.filter((m) => m.id !== AI_ID && m.id !== state.selfId);
  const selected = selectedId ? state.cards[selectedId] : undefined;
  const conflictCount = state.conflicts.length;
  const conflictCards = useMemo(() => new Set(state.conflicts.flatMap((c) => [c.cardA, c.cardB])), [state.conflicts]);

  const byCol = useMemo(() => {
    const out: Record<ColumnId, Card[]> = { draft: [], review: [], ready: [] };
    for (const c of Object.values(state.cards)) out[c.col].push(c);
    for (const k of Object.keys(out) as ColumnId[]) out[k].sort((a, b) => a.position - b.position);
    return out;
  }, [state.cards]);

  // --- cursors: x as a fraction of the board width (columns are fluid), y in px from the top.
  const onPointerMove = (e: React.PointerEvent) => {
    const el = regionRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    api.cursor({ x: (e.clientX - r.left + el.scrollLeft) / el.scrollWidth, y: e.clientY - r.top + el.scrollTop });
  };

  if (!me) {
    return suggestion ? <JoinDialog suggestion={suggestion} onJoin={save} /> : <div className="shimmer m-6 h-[70vh] rounded-xl" />;
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-panel/70 px-4 py-2.5 backdrop-blur lg:h-14 lg:flex-nowrap lg:gap-x-4 lg:py-0">
        <Logo small />
        <span className="text-faint">/</span>
        <h1 className="min-w-0 flex-1 basis-0 truncate text-sm lg:flex-initial lg:basis-auto font-medium">{state.snapshot?.board.name ?? "Connecting…"}</h1>
        <ConnectionDot status={state.status} />
        <div className="ml-auto shrink-0">
          <Presence ai={ai} others={others} me={me} />
        </div>
        <div className="flex w-full items-center gap-2 lg:w-auto lg:gap-3">
          <button
            onClick={api.checkConflicts}
            disabled={state.status !== "live"}
            className="flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-strong px-2.5 py-2 text-xs transition hover:border-accent/60 disabled:opacity-40 lg:flex-none lg:px-3 lg:py-1.5"
          >
            <AiMark className="size-3.5" />
            Check conflicts
            {conflictCount > 0 && (
              <span className="num rounded bg-bad/15 px-1.5 text-[11px] font-semibold text-bad">{conflictCount}</span>
            )}
          </button>
          <button
            onClick={() => window.open(`/b/${boardId}?as=${me.color.slice(1)}`, "_blank", "noopener")}
            className="flex-1 whitespace-nowrap rounded-lg bg-accent px-2.5 py-2 text-xs font-semibold text-bg transition hover:brightness-110 lg:flex-none lg:px-3 lg:py-1.5"
            title="Opens this board in a new tab as a different person"
            aria-label="Open a second tab"
          >
            <span className="hidden sm:inline">Open a </span>
            <span className="inline-block first-letter:uppercase sm:first-letter:lowercase">second tab</span>
          </button>
          <button
            onClick={() => {
              if (selectedId) select(null);
              setPanelOpen(!panelOpen);
            }}
            aria-expanded={panelOpen}
            className="whitespace-nowrap rounded-lg border border-line-strong px-2.5 py-2 text-xs transition hover:border-accent/60 lg:hidden"
          >
            {panelOpen ? "Board" : "Activity"}
          </button>
        </div>
      </header>

      {state.error && state.status !== "live" && (
        <div
          className={`border-b px-4 py-2 text-xs ${REALTIME_IS_LOCAL || state.status === "error" ? "border-bad/30 bg-bad/10 text-bad" : "border-warn/30 bg-warn/10 text-warn"}`}
        >
          {state.error}.
          {REALTIME_IS_LOCAL && (
            <>
              {" "}Is <span className="font-mono">npm run dev</span> running both processes?
            </>
          )}
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        <div
          ref={regionRef}
          onPointerMove={onPointerMove}
          onPointerLeave={() => api.cursor(null)}
          className="grid-bg relative min-w-0 flex-1 overflow-auto"
        >
          <div className="grid min-h-full min-w-[660px] grid-cols-3 gap-4 p-4">
            {COLUMNS.map((col) => (
              <Column
                key={col.id}
                id={col.id}
                label={col.label}
                cards={byCol[col.id]}
                members={state.members}
                selfId={state.selfId}
                selectedId={selectedId}
                conflictCards={conflictCards}
                commentCounts={state.comments}
                onSelect={select}
                onAdd={async () => {
                  const c = await api.create(col.id);
                  if (c) select(c.id);
                }}
                onMove={api.move}
              />
            ))}
          </div>
          <Cursors region={regionRef} cursors={state.cursors} members={state.members} ai={ai} cardsVersion={state.cards} />
        </div>

        <aside
          className={`${selected || panelOpen ? "flex" : "hidden"} absolute inset-0 z-30 flex-col bg-panel lg:static lg:flex lg:w-[380px] lg:shrink-0 lg:border-l lg:border-line lg:bg-panel/60`}
        >
          {selected ? (
            <CardPanel
              key={selected.id}
              card={selected}
              state={state}
              ai={ai}
              api={api}
              onClose={() => select(null)}
              onSelect={select}
            />
          ) : (
            <Sidebar state={state} onSelect={select} onResolve={api.resolveConflict} />
          )}
        </aside>
      </div>

      {toast && (
        <div className="fade-up fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-bad/40 bg-panel px-4 py-2 text-sm text-bad shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}

function ConnectionDot({ status }: { status: string }) {
  const color = status === "live" ? "bg-ok" : status === "error" ? "bg-bad" : "bg-warn";
  const label = status === "live" ? "Live" : status === "error" ? "Error" : status === "connecting" ? "Connecting" : "Reconnecting";
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-faint">
      <span className={`size-1.5 rounded-full ${color} ${status === "live" ? "" : "animate-pulse"}`} />
      {label}
    </span>
  );
}

function Presence({ ai, others, me }: { ai?: Member; others: Member[]; me: { name: string; color: string } }) {
  return (
    <div className="flex items-center gap-2">
      {ai && (
        <div
          className={`flex max-w-[260px] items-center gap-2 rounded-full border border-accent/30 bg-accent/5 p-0.5 sm:pr-3 ${ai.status ? "ai-working" : ""}`}
          title={ai.status ?? "Huddle AI is idle"}
        >
          <span className="grid size-6 place-items-center rounded-full bg-accent/15">
            <AiMark className="size-3.5" />
          </span>
          <span className="hidden truncate text-[11px] text-accent sm:inline">{ai.status ?? "Huddle AI"}</span>
        </div>
      )}
      <div className="flex -space-x-1.5">
        {others.slice(0, 5).map((m) => (
          <Avatar key={m.id} name={m.name} color={m.color} title={m.name} />
        ))}
        {others.length > 5 && (
          <span className="grid size-7 place-items-center rounded-full border-2 border-panel bg-panel-2 text-[10px] text-muted">
            +{others.length - 5}
          </span>
        )}
        <Avatar name={me.name} color={me.color} title={`${me.name} (you)`} you />
      </div>
    </div>
  );
}

function Column(props: {
  id: ColumnId;
  label: string;
  cards: Card[];
  members: Member[];
  selfId: string | null;
  selectedId: string | null;
  conflictCards: Set<string>;
  commentCounts: { cardId: string }[];
  onSelect: (id: string) => void;
  onAdd: () => void;
  onMove: (id: string, col: ColumnId, position: number) => void;
}) {
  const [over, setOver] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const dropPosition = (clientY: number, draggedId: string) => {
    const items = props.cards.filter((c) => c.id !== draggedId);
    const els = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-card-id]") ?? [])].filter(
      (el) => el.dataset.cardId !== draggedId,
    );
    let i = els.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return clientY < r.top + r.height / 2;
    });
    if (i === -1) i = items.length;
    const before = items[i - 1]?.position;
    const after = items[i]?.position;
    if (before === undefined && after === undefined) return 1;
    if (before === undefined) return after! - 1;
    if (after === undefined) return before + 1;
    return (before + after) / 2;
  };

  return (
    <section
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData("text/card-id");
        if (id) props.onMove(id, props.id, dropPosition(e.clientY, id));
      }}
      className={`flex min-h-0 flex-col rounded-xl border bg-panel/50 transition ${over ? "border-accent/50 bg-accent/[0.03]" : "border-line"}`}
    >
      <div className="flex items-center justify-between px-3.5 pb-2 pt-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
          {props.label} <span className="num ml-1 text-faint">{props.cards.length}</span>
        </h2>
        <button
          onClick={props.onAdd}
          className="rounded-md px-2 py-0.5 text-xs text-muted transition hover:bg-panel-2 hover:text-ink"
          aria-label={`Add a card to ${props.label}`}
        >
          + Add
        </button>
      </div>
      <div ref={listRef} className="flex flex-col gap-2.5 px-2.5 pb-3">
        {props.cards.map((c) => (
          <CardTile
            key={c.id}
            card={c}
            selected={props.selectedId === c.id}
            conflict={props.conflictCards.has(c.id)}
            comments={props.commentCounts.filter((x) => x.cardId === c.id).length}
            focusedBy={props.members.filter((m) => m.focusCardId === c.id && m.id !== props.selfId)}
            onSelect={() => props.onSelect(c.id)}
          />
        ))}
        {props.cards.length === 0 && (
          <p className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-xs text-faint">Drop cards here</p>
        )}
      </div>
    </section>
  );
}

function CardTile(props: {
  card: Card;
  selected: boolean;
  conflict: boolean;
  comments: number;
  focusedBy: Member[];
  onSelect: () => void;
}) {
  const { card } = props;
  const criteria = card.criteria.split("\n").filter((l) => l.trim()).length;
  const aiHere = props.focusedBy.find((m) => m.isAi);
  const ring = aiHere ? "ring-1 ring-accent/70 ai-working" : props.selected ? "ring-1 ring-ink/40" : "";
  const humanFocus = props.focusedBy.find((m) => !m.isAi);
  return (
    <article
      data-card-id={card.id}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/card-id", card.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={props.onSelect}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), props.onSelect())}
      tabIndex={0}
      className={`group cursor-pointer rounded-lg border bg-panel-2 p-3 text-left transition hover:border-line-strong focus-visible:outline-2 focus-visible:outline-accent ${
        props.conflict ? "border-bad/40" : "border-line"
      } ${ring}`}
      style={humanFocus && !aiHere ? { boxShadow: `0 0 0 1px ${humanFocus.color}` } : undefined}
    >
      <div className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-medium leading-snug">{card.title || "Untitled spec"}</h3>
        {props.focusedBy.length > 0 && (
          <div className="flex -space-x-1">
            {props.focusedBy.map((m) =>
              m.isAi ? (
                <span key={m.id} className="grid size-5 place-items-center rounded-full bg-accent/20" title="Huddle AI is working here">
                  <AiMark className="size-3" />
                </span>
              ) : (
                <span
                  key={m.id}
                  className="grid size-5 place-items-center rounded-full text-[9px] font-semibold text-bg"
                  style={{ background: m.color }}
                  title={`${m.name} is here`}
                >
                  {initials(m.name)}
                </span>
              ),
            )}
          </div>
        )}
      </div>
      {card.body && <p className="mt-1.5 line-clamp-2 text-xs text-muted">{card.body}</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px]">
        <span className={`num rounded px-1.5 py-0.5 ${criteria ? "bg-ok/10 text-ok" : "bg-white/5 text-faint"}`}>
          {criteria ? `${criteria} criteria` : "no criteria"}
        </span>
        {props.comments > 0 && <span className="num rounded bg-white/5 px-1.5 py-0.5 text-muted">{props.comments} 💬</span>}
        {props.conflict && <span className="rounded bg-bad/15 px-1.5 py-0.5 font-medium text-bad">conflict</span>}
      </div>
    </article>
  );
}

/** Remote cursors, plus the AI's cursor which glides to whichever card it's working on. */
function Cursors({
  region,
  cursors,
  members,
  ai,
  cardsVersion,
}: {
  region: React.RefObject<HTMLDivElement | null>;
  cursors: Record<string, { x: number; y: number }>;
  members: Member[];
  ai?: Member;
  cardsVersion: unknown;
}) {
  const [aiPos, setAiPos] = useState<{ x: number; y: number } | null>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = region.current;
    if (!el) return;
    const measure = () => {
      setWidth(el.scrollWidth);
      const target = ai?.focusCardId ? el.querySelector<HTMLElement>(`[data-card-id="${ai.focusCardId}"]`) : null;
      if (!target) return setAiPos(null);
      const r = el.getBoundingClientRect();
      const t = target.getBoundingClientRect();
      setAiPos({ x: t.right - r.left + el.scrollLeft - 28, y: t.top - r.top + el.scrollTop + t.height - 10 });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [region, ai?.focusCardId, cardsVersion]);

  const byId = new Map(members.map((m) => [m.id, m]));
  return (
    <div className="pointer-events-none absolute left-0 top-0 h-0 w-full">
      {Object.entries(cursors).map(([id, c]) => {
        const m = byId.get(id);
        if (!m) return null;
        return <CursorMark key={id} x={c.x * width} y={c.y} color={m.color} label={m.name} className="cursor-glide" />;
      })}
      {ai && aiPos && <CursorMark x={aiPos.x} y={aiPos.y} color={ai.color} label="Huddle AI" ai className="ai-glide" />}
    </div>
  );
}

function CursorMark({ x, y, color, label, ai, className }: { x: number; y: number; color: string; label: string; ai?: boolean; className?: string }) {
  return (
    <div className={`absolute left-0 top-0 z-20 ${className ?? ""}`} style={{ transform: `translate(${x}px, ${y}px)` }}>
      <svg width="16" height="18" viewBox="0 0 16 18" className="drop-shadow" aria-hidden>
        <path d="M1 1l5.5 15 2.2-6.3L15 7.5z" fill={color} stroke="#07090c" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
      <span
        className="ml-3 -mt-1 inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-bg shadow"
        style={{ background: color }}
      >
        {ai && <AiMark className="size-2.5" dark />}
        {label}
      </span>
    </div>
  );
}
