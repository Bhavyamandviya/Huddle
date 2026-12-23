import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { pool } from "@/lib/db";
import { aiConfig } from "../../server/ai";
import { createBoard } from "./actions";
import { Logo } from "@/components/logo";

export default function Home() {
  return (
    <main className="grid-bg flex-1">
      <div className="mx-auto max-w-5xl px-6 py-10">
        <header className="flex items-center justify-between">
          <Logo />
          <a
            href="https://github.com/Bhavyamandviya/Huddle"
            className="text-sm text-muted transition hover:text-ink"
            target="_blank"
            rel="noreferrer"
          >
            GitHub ↗
          </a>
        </header>

        <section className="mt-16 max-w-3xl fade-up">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent">Realtime · Multiplayer · AI teammate</p>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            A spec board where the AI is just another person in the room.
          </h1>
          <p className="mt-5 text-lg text-muted text-pretty">
            Write product specs together with live cursors, presence and field-level edits over WebSockets. Huddle AI joins
            as a visible collaborator: it drafts acceptance criteria into a card while everyone watches, flags specs that
            contradict each other, and answers when you <span className="font-mono text-accent">@ai</span> it in a thread.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/b/checkout-v2"
              className="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-bg transition hover:brightness-110"
            >
              Open the team board →
            </Link>
            <form action={createBoard} className="flex items-center gap-2">
              <input
                name="name"
                placeholder="New board name"
                aria-label="New board name"
                className="w-48 rounded-lg border border-line-strong bg-panel px-3 py-2.5 text-sm outline-none placeholder:text-faint focus:border-accent/60"
              />
              <button className="rounded-lg border border-line-strong px-4 py-2.5 text-sm text-ink transition hover:border-accent/60">
                Create
              </button>
            </form>
          </div>
          <Suspense fallback={<p className="mt-4 h-5 text-xs text-faint">&nbsp;</p>}>
            <AiMode />
          </Suspense>
        </section>

        <section className="mt-14 grid gap-4 sm:grid-cols-3">
          {[
            ["See it multiplayer", "Open the board, then click “Open a second tab”. Each tab joins as a different person: move the mouse, edit a card, drag between columns."],
            ["Watch the AI write", "Pick a card and hit “Draft criteria”. The text streams into the card in every tab at once, and the AI's cursor moves to the card it's working on."],
            ["Let it review", "Move a card to “In review” or hit “Check conflicts”. Huddle AI compares every spec and pins contradictions, like 30-minute sessions vs a 14-day “Remember me”."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-xl border border-line bg-panel/80 p-5">
              <h2 className="text-sm font-semibold">{t}</h2>
              <p className="mt-2 text-sm text-muted">{d}</p>
            </div>
          ))}
        </section>

        <section className="mt-14">
          <h2 className="text-sm font-semibold text-muted">Boards</h2>
          <Suspense fallback={<div className="shimmer mt-3 h-24 rounded-xl" />}>
            <BoardList />
          </Suspense>
        </section>
      </div>
    </main>
  );
}

async function AiMode() {
  await connection();
  const ai = aiConfig();
  return (
    <p className="mt-4 text-xs text-faint">
      AI teammate:{" "}
      {ai.mode === "claude" ? (
        <span className="text-ink">Claude ({ai.model})</span>
      ) : (
        <span className="text-ink">rule-based (templates and heuristics, not an LLM)</span>
      )}
    </p>
  );
}

async function BoardList() {
  await connection();
  const { rows } = await pool.query<{ id: string; name: string; cards: number; last: Date }>(
    `SELECT b.id, b.name,
            (SELECT count(*)::int FROM cards c WHERE c.board_id = b.id) AS cards,
            COALESCE((SELECT max(a.created_at) FROM activity a WHERE a.board_id = b.id), b.created_at) AS last
       FROM boards b ORDER BY (b.id = 'checkout-v2') DESC, last DESC LIMIT 12`,
  );
  if (!rows.length) return <p className="mt-3 text-sm text-faint">No boards yet. Run npm run db:setup to seed a starter board.</p>;
  return (
    <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel/80">
      {rows.map((b) => (
        <li key={b.id}>
          <Link href={`/b/${b.id}`} className="flex items-center justify-between px-5 py-3.5 transition hover:bg-panel-2">
            <span className="text-sm font-medium">
              {b.name}
              {b.id === "checkout-v2" && <span className="ml-2 rounded bg-accent/10 px-1.5 py-0.5 text-[10px] font-semibold text-accent">FEATURED</span>}
            </span>
            <span className="num text-xs text-faint">
              {b.cards} cards · active {b.last.toISOString().slice(0, 16).replace("T", " ")} UTC
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
