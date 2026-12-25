// End-to-end check of the realtime server with two Socket.IO clients, the way two browser tabs use it.
// Runs against a throwaway copy of the starter board, then deletes it. Needs `npm run dev` (or the
// realtime process) running. Usage: npm run verify
import "../server/env";
import { io, type Socket } from "socket.io-client";
import { createPool } from "../server/db";
import type { BoardSnapshot, ClientToServer, ServerToClient } from "../src/shared/protocol";

type Sock = Socket<ServerToClient, ClientToServer>;
const URL = process.env.NEXT_PUBLIC_REALTIME_URL ?? "http://localhost:4002";
const pool = createPool();
const boardId = `verify-${Date.now().toString(36)}`;

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failed++;
};
const wait = <T>(fn: (resolve: (v: T) => void) => void, ms = 15_000, label = "event") =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out waiting for ${label}`)), ms);
    fn((v) => {
      clearTimeout(t);
      resolve(v);
    });
  });

async function connect(name: string, color: string) {
  const s: Sock = io(URL, { transports: ["websocket"], forceNew: true });
  await wait<void>((r) => s.on("connect", () => r()), 5000, "connect");
  const snap = await wait<BoardSnapshot>((r) =>
    s.emit("join", { boardId, name, color }, (res) => {
      if (!res.ok) throw new Error(res.error);
      r(res.data!);
    }),
  );
  return { s, snap };
}

async function main() {
  // Copy the seeded starter board so the run never disturbs it.
  await pool.query("INSERT INTO boards (id, name) SELECT $1, 'Verify run' FROM boards WHERE id = 'checkout-v2'", [boardId]);
  const copied = await pool.query(
    `INSERT INTO cards (id, board_id, col, position, title, body, criteria, updated_by)
     SELECT $1 || '-' || id, $1, col, position, title, body, criteria, updated_by FROM cards WHERE board_id = 'checkout-v2'`,
    [boardId],
  );
  if (!copied.rowCount) throw new Error("Starter board missing: run npm run db:setup first.");

  const a = await connect("Verifier A", "#f472b6");
  const b = await connect("Verifier B", "#60a5fa");
  check("both clients joined and got a snapshot", a.snap.cards.length === copied.rowCount && b.snap.cards.length === copied.rowCount, `${b.snap.cards.length} cards`);
  console.log(`  AI teammate: ${b.snap.ai.mode}${b.snap.ai.model ? ` (${b.snap.ai.model})` : ""}`);

  const presence = await wait<number>((r) => {
    a.s.on("presence", (m) => m.length >= 3 && r(m.length));
    a.s.emit("focus", { cardId: null }); // nudges a presence broadcast
  });
  check("presence lists AI + both people", presence >= 3, `${presence} members`);

  const cursor = wait<{ x: number; y: number }>((r) => b.s.on("cursor", (c) => r(c)), 3000, "cursor");
  // Cursor updates are volatile (the server may drop any one), so keep sending like a moving mouse does.
  const moving = setInterval(() => a.s.emit("cursor", { x: 0.42, y: 120 }), 50);
  const c = await cursor.finally(() => clearInterval(moving));
  check("cursor relayed A → B", c.x === 0.42 && c.y === 120);

  const card = a.snap.cards.find((x) => x.title === "Session timeout")!;
  const edited = wait<string>((r) => b.s.on("card:field", (p) => p.field === "title" && p.id === card.id && r(p.value)), 3000, "edit");
  a.s.emit("card:edit", { id: card.id, field: "title", value: "Session timeout (edited)" });
  check("field edit relayed A → B", (await edited) === "Session timeout (edited)");

  // AI criteria: count streamed field updates on both clients, then confirm it was persisted.
  let streamA = 0, streamB = 0;
  a.s.on("card:field", (p) => p.id === card.id && p.field === "criteria" && p.by === "Huddle AI" && streamA++);
  b.s.on("card:field", (p) => p.id === card.id && p.field === "criteria" && p.by === "Huddle AI" && streamB++);
  const finalCard = wait<string>((r) => b.s.on("card:upsert", (x) => x.id === card.id && x.updatedBy === "Huddle AI" && r(x.criteria)), 120_000, "AI criteria");
  a.s.emit("ai:criteria", { cardId: card.id }, () => {});
  const criteria = await finalCard;
  check("AI criteria streamed to both clients", streamA > 3 && streamB > 3, `${streamA} / ${streamB} partial updates`);
  check("AI criteria are Given/When/Then lines", /given/i.test(criteria) && criteria.split("\n").length >= 3, `${criteria.split("\n").length} lines`);
  await new Promise((r) => setTimeout(r, 600));
  const db = await pool.query("SELECT criteria, title FROM cards WHERE id = $1", [card.id]);
  check("AI criteria and the edit persisted to Postgres", db.rows[0].criteria === criteria && db.rows[0].title === "Session timeout (edited)");

  // Conflicts
  const conflicts = wait<number>((r) => b.s.on("conflicts:set", (l) => r(l.length)), 120_000, "conflicts");
  a.s.emit("ai:conflicts", () => {});
  const n = await conflicts;
  check("conflict check pinned conflicts for everyone", n >= 1, `${n} found`);

  // @ai mention
  const reply = wait<string>((r) => b.s.on("comment:stream", (x) => x.done && r(x.body)), 120_000, "AI reply");
  b.s.emit("comment:add", { cardId: card.id, body: "@ai what's the status of the board?" }, () => {});
  const body = await reply;
  check("@ai mention got a streamed reply", body.length > 20, `${body.slice(0, 60)}…`);

  const ts = await pool.query("SELECT created_at FROM comments WHERE board_id = $1 LIMIT 1", [boardId]);
  check("timestamps come back in UTC", (ts.rows[0].created_at as Date).toISOString().endsWith("Z"));

  a.s.disconnect();
  b.s.disconnect();
}

main()
  .catch((e) => {
    console.error("✗", e instanceof Error ? e.message : e);
    failed++;
  })
  .finally(async () => {
    await pool.query("DELETE FROM boards WHERE id = $1", [boardId]);
    await pool.end();
    console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
    process.exit(failed ? 1 : 0);
  });
