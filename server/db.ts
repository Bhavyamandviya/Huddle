import pg from "pg";
import type { Activity, Card, ColumnId, Comment, Conflict } from "../src/shared/protocol";

// The machine running this may be in any timezone; pin every session to UTC so timestamptz
// values round-trip as UTC ISO strings.
export function createPool(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
  const pool = new pg.Pool({
    connectionString: url,
    options: "-c TimeZone=UTC",
    max: 8,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  // Hosted Postgres (Neon) drops idle connections: log it instead of crashing the process.
  pool.on("error", (e) => console.error("postgres pool error:", e.message));
  return pool;
}

const iso = (d: Date) => d.toISOString();

type CardRow = {
  id: string;
  col: ColumnId;
  position: number;
  title: string;
  body: string;
  criteria: string;
  version: number;
  updated_by: string;
  updated_at: Date;
};

export const toCard = (r: CardRow): Card => ({
  id: r.id,
  col: r.col,
  position: r.position,
  title: r.title,
  body: r.body,
  criteria: r.criteria,
  version: r.version,
  updatedBy: r.updated_by,
  updatedAt: iso(r.updated_at),
});

export class Store {
  constructor(private pool: pg.Pool) {}

  async board(id: string) {
    const { rows } = await this.pool.query<{ id: string; name: string }>(
      "SELECT id, name FROM boards WHERE id = $1",
      [id],
    );
    return rows[0] ?? null;
  }

  async cards(boardId: string): Promise<Card[]> {
    const { rows } = await this.pool.query<CardRow>(
      `SELECT id, col, position, title, body, criteria, version, updated_by, updated_at
         FROM cards WHERE board_id = $1 ORDER BY col, position`,
      [boardId],
    );
    return rows.map(toCard);
  }

  async comments(boardId: string): Promise<Comment[]> {
    const { rows } = await this.pool.query(
      `SELECT id, card_id, author, author_color, is_ai, body, created_at
         FROM comments WHERE board_id = $1 ORDER BY created_at`,
      [boardId],
    );
    return rows.map((r) => ({
      id: r.id,
      cardId: r.card_id,
      author: r.author,
      authorColor: r.author_color,
      isAi: r.is_ai,
      body: r.body,
      createdAt: iso(r.created_at),
    }));
  }

  async conflicts(boardId: string): Promise<Conflict[]> {
    const { rows } = await this.pool.query(
      `SELECT id, card_a, card_b, summary, created_at FROM conflicts
        WHERE board_id = $1 AND NOT resolved ORDER BY created_at`,
      [boardId],
    );
    return rows.map((r) => ({
      id: r.id,
      cardA: r.card_a,
      cardB: r.card_b,
      summary: r.summary,
      createdAt: iso(r.created_at),
    }));
  }

  async activity(boardId: string, limit = 40): Promise<Activity[]> {
    const { rows } = await this.pool.query(
      `SELECT id, actor, actor_color, kind, detail, created_at FROM activity
        WHERE board_id = $1 ORDER BY id DESC LIMIT $2`,
      [boardId, limit],
    );
    return rows.map((r) => ({
      id: Number(r.id),
      actor: r.actor,
      actorColor: r.actor_color,
      kind: r.kind,
      detail: r.detail,
      createdAt: iso(r.created_at),
    }));
  }

  async insertCard(boardId: string, c: Card) {
    await this.pool.query(
      `INSERT INTO cards (id, board_id, col, position, title, body, criteria, version, updated_by, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [c.id, boardId, c.col, c.position, c.title, c.body, c.criteria, c.version, c.updatedBy, c.updatedAt],
    );
  }

  async saveCard(c: Card) {
    await this.pool.query(
      `UPDATE cards SET col=$2, position=$3, title=$4, body=$5, criteria=$6, version=$7,
              updated_by=$8, updated_at=$9 WHERE id=$1`,
      [c.id, c.col, c.position, c.title, c.body, c.criteria, c.version, c.updatedBy, c.updatedAt],
    );
  }

  async deleteCard(id: string) {
    await this.pool.query("DELETE FROM cards WHERE id = $1", [id]);
  }

  async insertComment(boardId: string, c: Comment) {
    await this.pool.query(
      `INSERT INTO comments (id, board_id, card_id, author, author_color, is_ai, body, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [c.id, boardId, c.cardId, c.author, c.authorColor, c.isAi, c.body, c.createdAt],
    );
  }

  /** Replace the open conflict set for a board with a fresh AI pass. */
  async replaceConflicts(boardId: string, list: Conflict[]) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM conflicts WHERE board_id = $1 AND NOT resolved", [boardId]);
      for (const c of list) {
        await client.query(
          `INSERT INTO conflicts (id, board_id, card_a, card_b, summary, created_at)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [c.id, boardId, c.cardA, c.cardB, c.summary, c.createdAt],
        );
      }
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }

  async resolveConflict(id: string) {
    await this.pool.query("UPDATE conflicts SET resolved = true WHERE id = $1", [id]);
  }

  async logActivity(boardId: string, a: Omit<Activity, "id" | "createdAt">): Promise<Activity> {
    const { rows } = await this.pool.query(
      `INSERT INTO activity (board_id, actor, actor_color, kind, detail)
       VALUES ($1,$2,$3,$4,$5) RETURNING id, created_at`,
      [boardId, a.actor, a.actorColor, a.kind, a.detail],
    );
    return { ...a, id: Number(rows[0].id), createdAt: iso(rows[0].created_at) };
  }
}
