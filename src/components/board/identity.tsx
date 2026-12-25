"use client";

import { useLayoutEffect, useState } from "react";
import type { Me } from "./use-board";

const NAMES = ["Ada", "Grace", "Linus", "Margaret", "Alan", "Barbara", "Ken", "Radia", "Katherine", "Dennis", "Frances", "Edsger"];
const ROLES = ["PM", "Eng", "Design", "QA", "Data"];
export const COLORS = ["#f472b6", "#fbbf24", "#a78bfa", "#60a5fa", "#fb923c", "#34d399", "#f87171", "#c084fc"];

const KEY = "huddle:me";
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

/**
 * Identity lives in sessionStorage, so every browser tab is its own person: that's what makes the
 * two-tab flow work. `?as=…` forces a fresh identity (used by "Open a second tab").
 */
export function useIdentity() {
  const [me, setMe] = useState<Me | null>(null);
  const [suggestion, setSuggestion] = useState<Me | null>(null);

  // A layout effect, because a passive one can wait seconds in a background tab and leave the page blank.
  useLayoutEffect(() => {
    const url = new URL(window.location.href);
    const fresh = url.searchParams.has("as");
    // "Open a second tab" passes the opener's color so the new person gets a different one.
    const taken = `#${url.searchParams.get("as") ?? ""}`.toLowerCase();
    const saved = !fresh ? sessionStorage.getItem(KEY) : null;
    const suggested = { name: `${pick(NAMES)} (${pick(ROLES)})`, color: pick(COLORS.filter((c) => c !== taken)) };
    // Reading browser storage has to happen after mount; this is a one-time sync, not a cascade.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (saved) setMe(JSON.parse(saved) as Me);
    else setSuggestion(suggested);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const save = (m: Me) => {
    sessionStorage.setItem(KEY, JSON.stringify(m));
    // Drop ?as= only once the person has joined, so a reload keeps them (and effects can re-run safely).
    const url = new URL(window.location.href);
    if (url.searchParams.has("as")) {
      url.searchParams.delete("as");
      window.history.replaceState(null, "", url);
    }
    setMe(m);
  };

  return { me, suggestion, save };
}

export function JoinDialog({ suggestion, boardName, onJoin }: { suggestion: Me; boardName?: string; onJoin: (m: Me) => void }) {
  const [name, setName] = useState(suggestion.name);
  const [color, setColor] = useState(suggestion.color);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-4 backdrop-blur-sm">
      <form
        className="fade-up w-full max-w-sm rounded-2xl border border-line-strong bg-panel p-6 shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onJoin({ name: name.trim().slice(0, 40), color });
        }}
      >
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent">Join {boardName ?? "the board"}</p>
        <h2 className="mt-2 text-lg font-semibold">What should the team call you?</h2>
        <p className="mt-1 text-sm text-muted">No account needed. Each browser tab is a separate person.</p>
        <label className="mt-5 block text-xs text-muted" htmlFor="join-name">
          Name
        </label>
        <input
          id="join-name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full rounded-lg border border-line-strong bg-bg px-3 py-2 text-sm outline-none focus:border-accent/60"
        />
        <div className="mt-4 flex gap-2" role="radiogroup" aria-label="Cursor color">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={c === color}
              aria-label={c}
              onClick={() => setColor(c)}
              className={`size-6 rounded-full transition ${c === color ? "ring-2 ring-ink ring-offset-2 ring-offset-panel" : "opacity-70 hover:opacity-100"}`}
              style={{ background: c }}
            />
          ))}
        </div>
        <button className="mt-6 w-full rounded-lg bg-accent py-2.5 text-sm font-semibold text-bg transition hover:brightness-110">
          Join board
        </button>
      </form>
    </div>
  );
}
