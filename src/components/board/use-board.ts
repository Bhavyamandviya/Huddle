"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { REALTIME_IS_LOCAL, REALTIME_URL as URL } from "@/lib/realtime";
import type {
  Activity,
  BoardSnapshot,
  Card,
  ClientToServer,
  ColumnId,
  Comment,
  Conflict,
  EditableField,
  Member,
  ServerToClient,
} from "@/shared/protocol";

type Sock = Socket<ServerToClient, ClientToServer>;
export type Me = { name: string; color: string };

export type BoardState = {
  status: "connecting" | "live" | "reconnecting" | "error";
  error: string | null;
  snapshot: Omit<BoardSnapshot, "cards" | "comments" | "conflicts" | "activity" | "members"> | null;
  cards: Record<string, Card>;
  comments: Comment[];
  /** AI comments still streaming in, keyed by id. */
  streaming: Record<string, Comment>;
  conflicts: Conflict[];
  activity: Activity[];
  members: Member[];
  cursors: Record<string, { x: number; y: number }>;
  /** Last remote editor per card field, for the "Theo is typing" hint. */
  remoteEdit: Record<string, { by: string; at: number }>;
  selfId: string | null;
};

type Action =
  | { t: "status"; status: BoardState["status"]; error?: string }
  | { t: "snapshot"; s: BoardSnapshot; selfId: string }
  | { t: "presence"; members: Member[] }
  | { t: "cursor"; id: string; x: number; y: number }
  | { t: "cursorGone"; id: string }
  | { t: "upsert"; card: Card }
  | { t: "field"; id: string; field: EditableField; value: string; version: number; by: string; local?: boolean }
  | { t: "removed"; id: string }
  | { t: "comment"; c: Comment }
  | { t: "commentStream"; c: Comment & { done: boolean } }
  | { t: "conflicts"; list: Conflict[] }
  | { t: "activity"; a: Activity };

const initial: BoardState = {
  status: "connecting",
  error: null,
  snapshot: null,
  cards: {},
  comments: [],
  streaming: {},
  conflicts: [],
  activity: [],
  members: [],
  cursors: {},
  remoteEdit: {},
  selfId: null,
};

function reducer(s: BoardState, a: Action): BoardState {
  switch (a.t) {
    case "status":
      return { ...s, status: a.status, error: a.error ?? null };
    case "snapshot": {
      const { cards, comments, conflicts, activity, members, ...rest } = a.s;
      return {
        ...s,
        status: "live",
        error: null,
        snapshot: rest,
        cards: Object.fromEntries(cards.map((c) => [c.id, c])),
        comments,
        streaming: {},
        conflicts,
        activity,
        members,
        cursors: {},
        selfId: a.selfId,
      };
    }
    case "presence": {
      const ids = new Set(a.members.map((m) => m.id));
      const cursors = Object.fromEntries(Object.entries(s.cursors).filter(([id]) => ids.has(id)));
      return { ...s, members: a.members, cursors };
    }
    case "cursor":
      return { ...s, cursors: { ...s.cursors, [a.id]: { x: a.x, y: a.y } } };
    case "cursorGone": {
      const cursors = { ...s.cursors };
      delete cursors[a.id];
      return { ...s, cursors };
    }
    case "upsert":
      return { ...s, cards: { ...s.cards, [a.card.id]: a.card } };
    case "field": {
      const card = s.cards[a.id];
      if (!card) return s;
      // Ignore stale echoes: a version lower than what we hold was superseded.
      if (!a.local && a.version < card.version) return s;
      const next = { ...card, [a.field]: a.value, version: a.local ? card.version + 1 : a.version };
      const remoteEdit = a.local ? s.remoteEdit : { ...s.remoteEdit, [`${a.id}:${a.field}`]: { by: a.by, at: Date.now() } };
      return { ...s, cards: { ...s.cards, [a.id]: next }, remoteEdit };
    }
    case "removed": {
      const cards = { ...s.cards };
      delete cards[a.id];
      return { ...s, cards, comments: s.comments.filter((c) => c.cardId !== a.id) };
    }
    case "comment":
      return s.comments.some((c) => c.id === a.c.id) ? s : { ...s, comments: [...s.comments, a.c] };
    case "commentStream": {
      const streaming = { ...s.streaming };
      if (a.c.done) {
        delete streaming[a.c.id];
        const { done: _done, ...c } = a.c;
        void _done;
        return { ...s, streaming, comments: [...s.comments.filter((x) => x.id !== c.id), c] };
      }
      streaming[a.c.id] = a.c;
      return { ...s, streaming };
    }
    case "conflicts":
      return { ...s, conflicts: a.list };
    case "activity":
      return { ...s, activity: [a.a, ...s.activity].slice(0, 60) };
  }
}


export function useBoard(boardId: string, me: Me | null) {
  const [state, dispatch] = useReducer(reducer, initial);
  const sockRef = useRef<Sock | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    const socket: Sock = io(URL, { transports: ["websocket"] });
    sockRef.current = socket;

    const join = () =>
      socket.emit("join", { boardId, name: me.name, color: me.color }, (res) => {
        if (res.ok && res.data) dispatch({ t: "snapshot", s: res.data, selfId: socket.id ?? "" });
        else dispatch({ t: "status", status: "error", error: res.ok ? "Empty snapshot" : res.error });
      });

    socket.on("connect", join);
    socket.on("disconnect", () => dispatch({ t: "status", status: "reconnecting" }));
    socket.on("connect_error", () =>
      dispatch({ t: "status", status: "reconnecting", error: REALTIME_IS_LOCAL
          ? `Can't reach the realtime server at ${URL}`
          : "Waking up the realtime server. It runs on a free host that sleeps when idle, so the first connect can take up to a minute",
      }),
    );
    socket.on("presence", (members) => dispatch({ t: "presence", members }));
    socket.on("cursor", (c) => dispatch({ t: "cursor", ...c }));
    socket.on("cursor:gone", (id) => dispatch({ t: "cursorGone", id }));
    socket.on("card:upsert", (card) => dispatch({ t: "upsert", card }));
    socket.on("card:field", (p) => dispatch({ t: "field", ...p }));
    socket.on("card:removed", (id) => dispatch({ t: "removed", id }));
    socket.on("comment:added", (c) => dispatch({ t: "comment", c }));
    socket.on("comment:stream", (c) => dispatch({ t: "commentStream", c }));
    socket.on("conflicts:set", (list) => dispatch({ t: "conflicts", list }));
    socket.on("activity", (a) => dispatch({ t: "activity", a }));

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      sockRef.current = null;
    };
  }, [boardId, me]);

  const fail = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  }, []);

  const lastCursor = useRef(0);
  const api = {
    cursor: (p: { x: number; y: number } | null) => {
      const t = performance.now();
      if (p && t - lastCursor.current < 33) return; // ~30 fps is plenty for cursors
      lastCursor.current = t;
      sockRef.current?.emit("cursor", p);
    },
    focus: (cardId: string | null) => sockRef.current?.emit("focus", { cardId }),
    edit: (id: string, field: EditableField, value: string) => {
      dispatch({ t: "field", id, field, value, version: 0, by: "", local: true });
      sockRef.current?.emit("card:edit", { id, field, value });
    },
    create: (col: ColumnId) =>
      new Promise<Card | null>((resolve) =>
        sockRef.current?.emit("card:create", { col }, (r) => {
          if (!r.ok) fail(r.error);
          resolve(r.ok ? (r.data ?? null) : null);
        }),
      ),
    move: (id: string, col: ColumnId, position: number) => {
      const card = state.cards[id];
      if (card) dispatch({ t: "upsert", card: { ...card, col, position } }); // optimistic
      sockRef.current?.emit("card:move", { id, col, position });
    },
    remove: (id: string) => sockRef.current?.emit("card:delete", { id }),
    comment: (cardId: string, body: string) =>
      new Promise<boolean>((resolve) =>
        sockRef.current?.emit("comment:add", { cardId, body }, (r) => {
          if (!r.ok) fail(r.error);
          resolve(r.ok);
        }),
      ),
    resolveConflict: (id: string) => sockRef.current?.emit("conflict:resolve", { id }),
    draftCriteria: (cardId: string) =>
      sockRef.current?.emit("ai:criteria", { cardId }, (r) => {
        if (!r.ok) fail(r.error);
      }),
    checkConflicts: () =>
      sockRef.current?.emit("ai:conflicts", (r) => {
        if (!r.ok) fail(r.error);
      }),
  };

  return { state, api, toast };
}
