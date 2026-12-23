import "./env";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { Server, type Socket } from "socket.io";
import { z } from "zod";
import {
  AI_COLOR,
  AI_ID,
  AI_MENTION,
  AI_NAME,
  COLUMNS,
  type Card,
  type ClientToServer,
  type ColumnId,
  type Comment,
  type Conflict,
  type EditableField,
  type Member,
  type ServerToClient,
  type Ack,
} from "../src/shared/protocol";
import { createPool, Store } from "./db";
import { pickTeammate } from "./ai";
import type { BoardContext } from "./ai/types";

// Hosts such as Render assign the port through PORT.
const PORT = Number(process.env.PORT ?? process.env.REALTIME_PORT ?? 4002);
const ORIGINS = (process.env.WEB_ORIGIN ?? "http://localhost:3002").split(",").map((s) => s.trim());
const AI_JOBS_PER_HOUR = Number(process.env.HUDDLE_AI_JOBS_PER_HOUR ?? 60);

const store = new Store(createPool());
const teammate = pickTeammate();
const newId = () => randomUUID().replace(/-/g, "").slice(0, 12);
const now = () => new Date().toISOString();

type IO = Server<ClientToServer, ServerToClient>;
type Sock = Socket<ClientToServer, ServerToClient>;

/** In-memory state for one open board. Postgres is the source of truth on load; writes go through. */
class Room {
  cards = new Map<string, Card>();
  comments: Comment[] = [];
  conflicts: Conflict[] = [];
  members = new Map<string, Member>();
  ai: Member = { id: AI_ID, name: AI_NAME, color: AI_COLOR, isAi: true, focusCardId: null };
  /** Cards whose criteria the AI is currently writing; human edits to that field wait. */
  aiWriting = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  private queued = 0;
  private jobTimes: number[] = [];
  private saveTimers = new Map<string, NodeJS.Timeout>();
  private lastEditLog = new Map<string, number>();
  private conflictTimer: NodeJS.Timeout | null = null;

  constructor(readonly id: string, readonly name: string, private io: IO) {}

  static async load(id: string, io: IO) {
    const b = await store.board(id);
    if (!b) return null;
    const room = new Room(b.id, b.name, io);
    for (const c of await store.cards(id)) room.cards.set(c.id, c);
    room.comments = await store.comments(id);
    room.conflicts = await store.conflicts(id);
    return room;
  }

  get to() {
    return this.io.to(this.id);
  }

  presence() {
    this.to.emit("presence", [this.ai, ...this.members.values()]);
  }

  ctx(): BoardContext {
    const order = (c: Card) => COLUMNS.findIndex((x) => x.id === c.col) * 1e6 + c.position;
    return { boardName: this.name, cards: [...this.cards.values()].sort((a, b) => order(a) - order(b)), conflicts: this.conflicts };
  }

  /** Debounced write-through so live typing doesn't hit Postgres per keystroke. */
  scheduleSave(card: Card, delay = 400) {
    clearTimeout(this.saveTimers.get(card.id));
    this.saveTimers.set(
      card.id,
      setTimeout(() => {
        this.saveTimers.delete(card.id);
        const latest = this.cards.get(card.id);
        if (latest) store.saveCard(latest).catch((e) => console.error("saveCard", e));
      }, delay),
    );
  }

  async log(actor: { name: string; color: string }, kind: string, detail: string) {
    const a = await store.logActivity(this.id, { actor: actor.name, actorColor: actor.color, kind, detail });
    this.to.emit("activity", a);
  }

  /** Log "edited" at most once per person per card per 30 s. */
  logEdit(m: Member, card: Card, field: EditableField) {
    const key = `${m.id}:${card.id}`;
    const t = Date.now();
    if (t - (this.lastEditLog.get(key) ?? 0) < 30_000) return;
    this.lastEditLog.set(key, t);
    void this.log(m, "edit", `edited the ${field === "body" ? "spec" : field} of "${card.title || "untitled"}"`);
  }

  setAi(patch: Partial<Member>) {
    Object.assign(this.ai, patch);
    this.presence();
  }

  /** AI work runs one job at a time per board, like a single teammate would. */
  enqueue(label: string, job: () => Promise<void>) {
    const hour = Date.now() - 3_600_000;
    this.jobTimes = this.jobTimes.filter((t) => t > hour);
    if (teammate.mode === "claude" && this.jobTimes.length >= AI_JOBS_PER_HOUR) {
      throw new Error("Huddle AI has hit this board's hourly limit. Try again later.");
    }
    this.jobTimes.push(Date.now());
    this.queued++;
    if (this.queued > 1) this.setAi({ status: `${this.ai.status ?? "Working"} · ${this.queued - 1} queued` });
    this.queue = this.queue
      .then(job)
      .catch(async (e) => {
        console.error(`AI job "${label}" failed:`, e);
        await this.log(this.ai, "error", `couldn't finish "${label}": ${e instanceof Error ? e.message : "unknown error"}`);
      })
      .finally(() => {
        this.queued--;
        this.setAi({ focusCardId: null, status: undefined });
      });
  }

  draftCriteria(cardId: string) {
    const card = this.cards.get(cardId);
    if (!card) throw new Error("Card not found");
    this.enqueue(`criteria for ${card.title}`, async () => {
      const c = this.cards.get(cardId);
      if (!c) return;
      this.aiWriting.add(c.id);
      this.setAi({ focusCardId: c.id, status: `Drafting criteria for "${c.title}"` });
      const emit = throttle((text: string) => {
        c.criteria = text;
        c.version++;
        this.to.emit("card:field", { id: c.id, field: "criteria", value: text, version: c.version, by: AI_NAME });
      }, 60);
      try {
        const text = await teammate.draftCriteria(c, this.ctx(), emit);
        emit.flush();
        c.criteria = text;
        c.version++;
        c.updatedBy = AI_NAME;
        c.updatedAt = now();
        this.to.emit("card:upsert", c);
        await store.saveCard(c);
        await this.log(this.ai, "ai", `drafted ${text.split("\n").filter(Boolean).length} acceptance criteria for "${c.title}"`);
      } finally {
        this.aiWriting.delete(c.id);
      }
    });
  }

  checkConflicts(reason: string) {
    this.enqueue("conflict check", async () => {
      this.setAi({ focusCardId: null, status: `Checking ${this.cards.size} cards for conflicts` });
      const found = await teammate.findConflicts(this.ctx());
      const list: Conflict[] = found.map((f) => ({ id: newId(), ...f, createdAt: now() }));
      await store.replaceConflicts(this.id, list);
      this.conflicts = list;
      this.to.emit("conflicts:set", list);
      await this.log(
        this.ai,
        "ai",
        list.length ? `found ${list.length} conflict${list.length > 1 ? "s" : ""} between specs (${reason})` : `checked the board: no conflicts (${reason})`,
      );
    });
  }

  /** Re-check shortly after a card lands in review, so the AI behaves like a proactive reviewer. */
  scheduleConflictCheck() {
    if (this.conflictTimer) clearTimeout(this.conflictTimer);
    this.conflictTimer = setTimeout(() => {
      this.conflictTimer = null;
      try {
        this.checkConflicts("a card moved to review");
      } catch (e) {
        console.error(e);
      }
    }, 1500);
  }

  reply(cardId: string) {
    this.enqueue("reply", async () => {
      const card = this.cards.get(cardId);
      if (!card) return;
      this.setAi({ focusCardId: card.id, status: `Replying on "${card.title}"` });
      const thread = this.comments.filter((c) => c.cardId === card.id);
      const comment: Comment = {
        id: newId(),
        cardId: card.id,
        author: AI_NAME,
        authorColor: AI_COLOR,
        isAi: true,
        body: "",
        createdAt: now(),
      };
      const emit = throttle((text: string) => this.to.emit("comment:stream", { ...comment, body: text, done: false }), 60);
      const body = await teammate.reply(card, thread, this.ctx(), emit);
      emit.flush();
      comment.body = body;
      this.comments.push(comment);
      await store.insertComment(this.id, comment);
      this.to.emit("comment:stream", { ...comment, done: true });
    });
  }
}

/** Trailing-edge throttle with an explicit flush, for streaming text over the socket. */
function throttle(fn: (s: string) => void, ms: number) {
  let last = 0;
  let pending: string | null = null;
  let timer: NodeJS.Timeout | null = null;
  const run = () => {
    if (pending === null) return;
    last = Date.now();
    const v = pending;
    pending = null;
    fn(v);
  };
  const t = (s: string) => {
    pending = s;
    const wait = ms - (Date.now() - last);
    if (wait <= 0) run();
    else if (!timer) timer = setTimeout(() => ((timer = null), run()), wait);
  };
  t.flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    run();
  };
  return t;
}

// --- server ----------------------------------------------------------------------------------

const http = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, ai: teammate.mode, model: teammate.model, rooms: rooms.size }));
    return;
  }
  res.writeHead(404).end();
});

const io: IO = new Server(http, { cors: { origin: ORIGINS } });
const rooms = new Map<string, Promise<Room | null>>();

function getRoom(id: string) {
  let r = rooms.get(id);
  if (!r) {
    r = Room.load(id, io);
    rooms.set(id, r);
    r.then((x) => x ?? rooms.delete(id)).catch(() => rooms.delete(id));
  }
  return r;
}

const Join = z.object({
  boardId: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(40),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
});
const Col = z.enum(["draft", "review", "ready"]);
const Field = z.enum(["title", "body", "criteria"]);
const LIMITS: Record<EditableField, number> = { title: 140, body: 4000, criteria: 4000 };

const errMsg = (e: unknown) => (e instanceof z.ZodError ? "Invalid input" : e instanceof Error ? e.message : "Unknown error");

io.on("connection", (socket: Sock) => {
  let room: Room | null = null;
  let me: Member | null = null;

  /** Wrap a handler so bad input or a thrown error never kills the socket. */
  const guard =
    <A extends unknown[]>(fn: (...args: A) => unknown | Promise<unknown>) =>
    async (...args: A) => {
      try {
        if (!room || !me) throw new Error("Join a board first");
        await fn(...args);
      } catch (e) {
        const ack = args.find((a) => typeof a === "function") as ((r: { ok: false; error: string }) => void) | undefined;
        if (ack) ack({ ok: false, error: errMsg(e) });
        else console.error(e);
      }
    };

  socket.on("join", async (payload, ack) => {
    try {
      const p = Join.parse(payload);
      const r = await getRoom(p.boardId);
      if (!r) return ack({ ok: false, error: "Board not found" });
      room = r;
      me = { id: socket.id, name: p.name, color: p.color, isAi: false, focusCardId: null };
      r.members.set(socket.id, me);
      await socket.join(r.id);
      ack({
        ok: true,
        data: {
          board: { id: r.id, name: r.name },
          cards: [...r.cards.values()],
          comments: r.comments,
          conflicts: r.conflicts,
          activity: await store.activity(r.id),
          members: [r.ai, ...r.members.values()],
          ai: { mode: teammate.mode, model: teammate.model },
        },
      });
      r.presence(); // presence, not the activity log, shows who's here; reconnects would spam it
    } catch (e) {
      ack({ ok: false, error: errMsg(e) });
    }
  });

  socket.on("cursor", (p) => {
    if (!room) return;
    if (!p) return void socket.to(room.id).emit("cursor:gone", socket.id);
    const x = Number(p.x), y = Number(p.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    socket.volatile.to(room.id).emit("cursor", { id: socket.id, x, y });
  });

  socket.on(
    "focus",
    guard((p: { cardId: string | null }) => {
      me!.focusCardId = p.cardId && room!.cards.has(p.cardId) ? p.cardId : null;
      room!.presence();
    }),
  );

  socket.on(
    "card:create",
    guard(async (p: { col: ColumnId; title?: string }, ack: Ack<Card>) => {
      const r = room!;
      const col = Col.parse(p.col);
      const inCol = [...r.cards.values()].filter((c) => c.col === col);
      const card: Card = {
        id: newId(),
        col,
        position: Math.max(0, ...inCol.map((c) => c.position)) + 1,
        title: (p.title ?? "").slice(0, LIMITS.title) || "Untitled spec",
        body: "",
        criteria: "",
        version: 1,
        updatedBy: me!.name,
        updatedAt: now(),
      };
      r.cards.set(card.id, card);
      await store.insertCard(r.id, card);
      r.to.emit("card:upsert", card);
      ack({ ok: true, data: card });
      void r.log(me!, "create", `added "${card.title}"`);
    }),
  );

  socket.on(
    "card:edit",
    guard((p: { id: string; field: EditableField; value: string }) => {
      const r = room!;
      const field = Field.parse(p.field);
      const card = r.cards.get(p.id);
      if (!card || typeof p.value !== "string") return;
      if (field === "criteria" && r.aiWriting.has(card.id)) return; // AI holds this field right now
      card[field] = p.value.slice(0, LIMITS[field]);
      card.version++;
      card.updatedBy = me!.name;
      card.updatedAt = now();
      socket.to(r.id).emit("card:field", { id: card.id, field, value: card[field], version: card.version, by: me!.name });
      r.scheduleSave(card);
      r.logEdit(me!, card, field);
    }),
  );

  socket.on(
    "card:move",
    guard(async (p: { id: string; col: ColumnId; position: number }) => {
      const r = room!;
      const card = r.cards.get(p.id);
      if (!card) return;
      const col = Col.parse(p.col);
      const position = z.number().finite().parse(p.position);
      const from = card.col;
      Object.assign(card, { col, position, version: card.version + 1, updatedBy: me!.name, updatedAt: now() });
      r.to.emit("card:upsert", card);
      await store.saveCard(card);
      if (from !== col) {
        void r.log(me!, "move", `moved "${card.title}" to ${COLUMNS.find((c) => c.id === col)!.label}`);
        if (col === "review") r.scheduleConflictCheck();
      }
    }),
  );

  socket.on(
    "card:delete",
    guard(async (p: { id: string }) => {
      const r = room!;
      const card = r.cards.get(p.id);
      if (!card) return;
      r.cards.delete(card.id);
      r.comments = r.comments.filter((c) => c.cardId !== card.id);
      const before = r.conflicts.length;
      r.conflicts = r.conflicts.filter((c) => c.cardA !== card.id && c.cardB !== card.id);
      await store.deleteCard(card.id);
      r.to.emit("card:removed", card.id);
      if (before !== r.conflicts.length) r.to.emit("conflicts:set", r.conflicts);
      void r.log(me!, "delete", `deleted "${card.title}"`);
    }),
  );

  socket.on(
    "comment:add",
    guard(async (p: { cardId: string; body: string }, ack: Ack) => {
      const r = room!;
      const body = z.string().trim().min(1).max(2000).parse(p.body);
      const card = r.cards.get(p.cardId);
      if (!card) throw new Error("Card not found");
      const comment: Comment = {
        id: newId(),
        cardId: card.id,
        author: me!.name,
        authorColor: me!.color,
        isAi: false,
        body,
        createdAt: now(),
      };
      r.comments.push(comment);
      await store.insertComment(r.id, comment);
      r.to.emit("comment:added", comment);
      ack({ ok: true });
      if (AI_MENTION.test(body)) r.reply(card.id);
    }),
  );

  socket.on(
    "conflict:resolve",
    guard(async (p: { id: string }) => {
      const r = room!;
      const c = r.conflicts.find((x) => x.id === p.id);
      if (!c) return;
      r.conflicts = r.conflicts.filter((x) => x.id !== p.id);
      await store.resolveConflict(c.id);
      r.to.emit("conflicts:set", r.conflicts);
      void r.log(me!, "resolve", `marked a conflict resolved`);
    }),
  );

  socket.on(
    "ai:criteria",
    guard((p: { cardId: string }, ack: Ack) => {
      room!.draftCriteria(p.cardId);
      ack({ ok: true });
    }),
  );

  socket.on(
    "ai:conflicts",
    guard((ack: Ack) => {
      room!.checkConflicts(`asked by ${me!.name}`);
      ack({ ok: true });
    }),
  );

  socket.on("disconnect", () => {
    if (!room || !me) return;
    room.members.delete(socket.id);
    socket.to(room.id).emit("cursor:gone", socket.id);
    room.presence();
  });
});

http.listen(PORT, () => {
  console.log(`Huddle realtime on :${PORT} · AI teammate: ${teammate.mode}${teammate.model ? ` (${teammate.model})` : ""}`);
});
