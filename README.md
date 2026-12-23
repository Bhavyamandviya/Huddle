# Huddle

**A real-time spec board where the AI is just another person in the room.**

**Live: [huddle-eight-nu.vercel.app](https://huddle-eight-nu.vercel.app/b/checkout-v2).** Open it in two tabs. The realtime server runs on a free Render instance that sleeps when idle, so the first visit can take up to a minute to connect while it wakes.

Product teams write specs on cards together, with live cursors, presence and field-level edits over WebSockets. Huddle AI joins the board as a visible collaborator: it has a presence chip and its own cursor. It drafts acceptance criteria into a card while everyone watches, flags specs that contradict each other, and answers when someone writes `@ai` in a thread.

![Huddle AI drafting acceptance criteria live while a teammate's cursor moves across the board](docs/board-live.jpg)

<sub>Maya's tab. Theo, in another tab, asked the AI to draft criteria for "Guest checkout". The text streams into the card for everyone, the AI's cursor sits on the card it's working on, Theo's cursor is live, and the conflict check has already flagged three contradictions.</sub>

## Try it in 30 seconds

1. Open the team board and pick a name.
2. Click **Open a second tab**. It joins as a different person with a different colour.
3. Move the mouse, edit a card, or drag a card between columns, and watch the other tab.
4. Open a card and hit **Draft criteria**. Both tabs see the text stream in.
5. Hit **Check conflicts**, or drag a card into *In review*. The AI pins contradictions such as *30-minute sessions* vs *14-day "Remember me"*.
6. In a card thread, write `@ai which one wins?`.

Everything works without an API key. With no key set, a scripted, rule-based teammate stands in for Claude (see [Demo mode](#demo-mode)).

| Conflicts pinned for everyone | `@ai` in a thread |
| --- | --- |
| ![Conflict list](docs/conflicts.jpg) | ![AI reply in a thread](docs/ai-reply.jpg) |

## What's interesting

- **The AI is a participant, not a sidebar.** It is a member of the room's presence list like any person. While it works it sets `focusCardId` and a status ("Drafting criteria for…"), and every client renders its cursor gliding to that card. Its edits travel the same `card:field` path as a human's keystrokes, so streaming AI output and multiplayer editing are one mechanism, not two.
- **Field-level last-writer-wins with versions.** Edits are sent per field (`title`, `body`, `criteria`) with a server-assigned version. Clients drop stale echoes, and other people see an "is typing…" hint on the field being changed. While the AI writes a card's criteria, the server holds that field and ignores human writes to it until the AI finishes.
- **One AI job at a time per board.** AI work runs through a per-room promise queue, the way a single teammate works through requests. The presence chip shows how many jobs are queued. In Claude mode there's an hourly cap per board.
- **Debounced write-through to Postgres.** Rooms live in memory for speed. Typing is saved after 400 ms of quiet, and structural changes (create, move, delete, comments, conflicts) are written immediately. A reload or a server restart comes back from Postgres.
- **Cursors that survive different window sizes.** x is sent as a fraction of the board width (the columns are fluid) and y in pixels, throttled to about 30 fps and sent as `volatile` so slow clients drop frames instead of building lag.
- **A typed wire protocol.** [`src/shared/protocol.ts`](src/shared/protocol.ts) defines every event and payload once. Both the Socket.IO server and the React client are generic over it, so a renamed event is a compile error on both sides. The server re-validates every payload with zod.
- **The Claude integration** ([`server/ai/claude.ts`](server/ai/claude.ts)) streams text with the official `@anthropic-ai/sdk` and forwards partial text, throttled to 60 ms, to the room. The conflict check uses structured outputs (a JSON schema) and keeps only card ids that exist. Requests opt into server-side refusal fallbacks and set `effort` explicitly: medium for criteria and conflicts, low for chat replies.

## Architecture

```mermaid
flowchart LR
  subgraph Browser tabs
    A[Next.js client<br/>useBoard reducer]
    B[Next.js client<br/>another person]
  end
  A <-- Socket.IO --> RT
  B <-- Socket.IO --> RT
  subgraph RT[Realtime server · Node + Socket.IO]
    R[Room per board<br/>presence · cursors · cards<br/>AI job queue]
    T{Teammate}
    T --> C[ClaudeTeammate<br/>@anthropic-ai/sdk]
    T --> D[DemoTeammate<br/>rules + templates]
    R --> T
  end
  R -- debounced write-through --> PG[(Postgres<br/>boards · cards · comments<br/>conflicts · activity)]
  N[Next.js server<br/>landing page · create board] --> PG
```

Two processes run from one package, started together by `npm run dev`:

| Process | Port | What it does |
| --- | --- | --- |
| Next.js 16 (App Router, Cache Components) | 3002 | Landing page and board list (server components that read Postgres), board UI (client) |
| Realtime server (`server/index.ts`, run with `tsx`) | 4002 | Socket.IO rooms, presence, cursors, edits, the AI teammate, Postgres writes |

```
server/
  index.ts        Socket.IO server, Room (state, queue, AI orchestration), event handlers
  db.ts           Postgres access, pool pinned to UTC
  ai/claude.ts    Claude teammate: streamed criteria and replies, structured-output conflict check
  ai/demo.ts      Scripted teammate for keyless demos
src/
  shared/protocol.ts       typed events shared by client and server
  components/board/        board, card panel, sidebar, identity, useBoard hook
  app/                     landing page, /b/[id] route, create-board server action
db/schema.sql     tables: boards, cards, comments, conflicts, activity (timestamptz everywhere)
scripts/          db-setup (create, migrate, seed) and verify (two-client end-to-end check)
```

### Socket events

| Client → server | Server → clients |
| --- | --- |
| `join` (acks with a full snapshot) | `presence`: members including the AI, with focus and status |
| `cursor` (volatile), `focus` | `cursor`, `cursor:gone` |
| `card:create`, `card:edit`, `card:move`, `card:delete` | `card:upsert`, `card:field` (per field, versioned), `card:removed` |
| `comment:add` (with `@ai`, queues a reply) | `comment:added`, `comment:stream` (growing AI reply) |
| `ai:criteria`, `ai:conflicts`, `conflict:resolve` | `conflicts:set`, `activity` |

## Setup

Requirements: Node 20+ and PostgreSQL 14+. Docker isn't needed.

```bash
npm install
cp .env.example .env.local     # set DATABASE_URL (the database is created for you)
npm run db:setup               # creates the database, applies the schema, seeds the starter board
npm run dev                    # Next.js on :3002 + realtime server on :4002
```

Open http://localhost:3002 and click **Open the team board**.

### Using Claude

Set one of these and restart `npm run dev`:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

With `ant auth login` there's no environment variable for Huddle to detect, so also set `HUDDLE_AI=claude`. The default model is `claude-opus-5-6`; override it with `HUDDLE_MODEL`. `HUDDLE_AI=demo` forces the scripted teammate even when credentials exist.

### Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | required | Postgres connection string |
| `ANTHROPIC_API_KEY` | empty | Turns on the Claude teammate |
| `HUDDLE_AI` | auto | `claude` or `demo` to force a mode |
| `HUDDLE_MODEL` | `claude-opus-5-6` | Model for the Claude teammate |
| `HUDDLE_AI_JOBS_PER_HOUR` | `60` | Per-board cap on AI jobs in Claude mode |
| `REALTIME_PORT` | `4002` | Socket.IO server port |
| `NEXT_PUBLIC_REALTIME_URL` | `http://localhost:4002` | Where the browser connects |
| `WEB_ORIGIN` | `http://localhost:3002` | Allowed CORS origins for sockets (comma-separated) |

### Scripts

| Script | |
| --- | --- |
| `npm run dev` | Both processes with hot reload |
| `npm run db:setup` | Create the database, apply the schema and seed. `-- --reset` re-seeds the starter board |
| `npm run verify` | With `dev` running: two Socket.IO clients join a throwaway copy of the starter board and check presence, cursor relay, edit relay, AI streaming to both clients, persistence, conflicts, `@ai` replies and UTC timestamps |
| `npm run typecheck` / `lint` / `build` | The usual |

## Demo mode

Without credentials, `DemoTeammate` stands in. It is honest about being rule-based, and the UI labels it "demo mode":

- **Criteria:** pulls requirement sentences out of the spec (must, can, within, up to, …), rewrites them as Given/then lines, and adds edge cases picked by keyword (limits, email delivery, deletion audit, sign-in lockout, declined payments, large exports, uploads, empty search).
- **Conflicts:** finds pairs of cards that give different durations for the same topic (session length, retention, invite expiry) and pairs that state opposite policies (guest checkout vs required account, deletion vs retention, public vs private, on-by-default vs opt-in).
- **Replies:** works out what the question is about (conflicts, status, criteria, estimates) and answers from the board's actual state.

It "types" its output word by word through the same throttled streaming path Claude uses, so the realtime behaviour you see in demo mode is the same as with Claude.

## Deployment

The live demo runs in two pieces, both on free tiers:

- **Next.js app on Vercel.** Env: `DATABASE_URL` (pooled) and `NEXT_PUBLIC_REALTIME_URL`.
- **Realtime server on Render** ([`render.yaml`](render.yaml)): `npm ci`, then `npx tsx server/index.ts`, with a health check on `/health`. Env: `DATABASE_URL` and `HUDDLE_AI=demo`. It listens on the `PORT` that Render sets.
- **Postgres on Neon.** Run `npm run db:setup` once with `DATABASE_URL` set.

A free Render instance sleeps after 15 minutes idle. The landing page pings `/health` so the server starts waking early. While it wakes, the board shows a notice and Socket.IO keeps retrying, then joins on its own once the server is up.

## Status and limitations

- Verified locally in the built-in browser with two tabs (presence, live cursors, an AI edit streaming into both tabs, conflicts, `@ai` replies) and with `npm run verify`. Type-check, lint and build are clean.
- The Claude teammate type-checks against `@anthropic-ai/sdk`, but it hasn't been run against the live API yet, because the build machine had no credentials.
- Text editing is last-writer-wins per field, which is fine for short spec fields. Character-level merging of simultaneous edits to the same field would need a CRDT (Yjs) or OT, and the per-field protocol is where one would plug in.
- There's no authentication: identity is a name per browser tab, by design for the demo. The rooms are single-process. Scaling out would use the Socket.IO Redis adapter plus a shared AI job queue.
