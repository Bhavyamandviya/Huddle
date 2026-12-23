// Creates the database named in DATABASE_URL (if missing), applies db/schema.sql and seeds the
// starter board. Re-running is safe; pass --reset to wipe and re-seed the starter board.
import "../server/env";
import { readFileSync } from "node:fs";
import pg from "pg";
import { createPool } from "../server/db";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
const reset = process.argv.includes("--reset");

async function ensureDatabase() {
  const u = new URL(url!);
  const name = decodeURIComponent(u.pathname.slice(1));
  u.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: u.toString() });
  await admin.connect();
  const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (!rowCount) {
    await admin.query(`CREATE DATABASE "${name.replace(/"/g, '""')}"`);
    console.log(`created database ${name}`);
  }
  await admin.end();
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

const CARDS = [
  {
    id: "guest-checkout",
    col: "draft",
    title: "Guest checkout",
    body: "Shoppers can buy without creating an account. They enter email and shipping address only. The order confirmation is emailed within 1 minute.",
    criteria: "",
  },
  {
    id: "session-timeout",
    col: "draft",
    title: "Session timeout",
    body: "For security, sessions expire after 30 minutes of inactivity. Users must sign in again to continue and their cart is preserved.",
    criteria: "",
  },
  {
    id: "promo-codes",
    col: "draft",
    title: "Promo codes",
    body: "Customers can apply one promo code per order. Codes should be easy to enter and validated quickly. Expired codes show a clear message.",
    criteria: "",
  },
  {
    id: "remember-me",
    col: "review",
    title: "Remember me",
    body: "A \"Remember me\" checkbox on sign-in keeps users signed in for 14 days on trusted devices.",
    criteria:
      "- Given the box is ticked, when the user signs in, then a 14-day refresh token is issued\n- Given the user signs out, when they return, then they must sign in again",
  },
  {
    id: "verified-accounts",
    col: "review",
    title: "Verified accounts for orders",
    body: "Fraud team request: every order must be tied to a verified customer. Checkout requires an account with a verified email address before payment.",
    criteria: "",
  },
  {
    id: "saved-carts",
    col: "review",
    title: "Saved carts",
    body: "Signed-in customers can save up to 5 carts and name them. Saved carts expire after 90 days without activity.",
    criteria: "",
  },
  {
    id: "account-deletion",
    col: "ready",
    title: "Account deletion",
    body: "When a user deletes their account, all personal data is deleted within 24 hours and a confirmation email is sent.",
    criteria:
      "- Given a signed-in user, when they confirm deletion with their password, then the account is disabled immediately\n- Given deletion was requested, when 24 hours pass, then personal data is gone from primary storage",
  },
  {
    id: "invoice-retention",
    col: "ready",
    title: "Invoice retention",
    body: "Invoices and order records are retained for 7 years for tax compliance, including the customer's name and billing address.",
    criteria: "",
  },
] as const;

const COMMENTS = [
  { card: "remember-me", author: "Maya Okafor", color: "#f472b6", body: "Security signed off on 14 days as long as it's device-bound.", ago: 95 },
  { card: "verified-accounts", author: "Theo Lindqvist", color: "#fbbf24", body: "This came from the chargeback review last week. Not optional for EU orders.", ago: 80 },
  { card: "guest-checkout", author: "Maya Okafor", color: "#f472b6", body: "Conversion is the whole point of this one. Account creation drops ~23% of carts.", ago: 60 },
];

async function seed(pool: pg.Pool) {
  const exists = await pool.query("SELECT 1 FROM boards WHERE id = 'checkout-v2'");
  if (exists.rowCount && !reset) {
    console.log("starter board already exists (use --reset to re-seed)");
    return;
  }
  await pool.query("DELETE FROM boards WHERE id = 'checkout-v2'");
  await pool.query("INSERT INTO boards (id, name, created_at) VALUES ('checkout-v2', 'Checkout v2: Q1 spec', $1)", [minutesAgo(240)]);
  let pos = 0;
  for (const [i, c] of CARDS.entries()) {
    await pool.query(
      `INSERT INTO cards (id, board_id, col, position, title, body, criteria, version, updated_by, created_at, updated_at)
       VALUES ($1,'checkout-v2',$2,$3,$4,$5,$6,1,$7,$8,$8)`,
      [c.id, c.col, ++pos, c.title, c.body, c.criteria, i % 2 ? "Theo Lindqvist" : "Maya Okafor", minutesAgo(200 - i * 12)],
    );
  }
  for (const [i, c] of COMMENTS.entries()) {
    await pool.query(
      `INSERT INTO comments (id, board_id, card_id, author, author_color, is_ai, body, created_at)
       VALUES ($1,'checkout-v2',$2,$3,$4,false,$5,$6)`,
      [`seed-c${i}`, c.card, c.author, c.color, c.body, minutesAgo(c.ago)],
    );
  }
  const acts: [string, string, string, number][] = [
    ["Maya Okafor", "#f472b6", "created the board", 240],
    ["Theo Lindqvist", "#fbbf24", 'moved "Account deletion" to Ready to build', 120],
    ["Maya Okafor", "#f472b6", 'moved "Remember me" to In review', 100],
  ];
  for (const [actor, color, detail, ago] of acts) {
    await pool.query(
      `INSERT INTO activity (board_id, actor, actor_color, kind, detail, created_at) VALUES ('checkout-v2',$1,$2,'seed',$3,$4)`,
      [actor, color, detail, minutesAgo(ago)],
    );
  }
  console.log(`seeded starter board: ${CARDS.length} cards, ${COMMENTS.length} comments`);
}

await ensureDatabase();
const pool = createPool();
await pool.query(readFileSync("db/schema.sql", "utf8"));
console.log("schema applied");
await seed(pool);
await pool.end();
