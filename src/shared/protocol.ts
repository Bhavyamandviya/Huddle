// Wire protocol shared by the Next.js client and the Socket.IO server.
// Every event name and payload lives here, so both sides are type-checked against one contract.

export const COLUMNS = [
  { id: "draft", label: "Drafting" },
  { id: "review", label: "In review" },
  { id: "ready", label: "Ready to build" },
] as const;

export type ColumnId = (typeof COLUMNS)[number]["id"];

export const AI_ID = "huddle-ai";
export const AI_NAME = "Huddle AI";
export const AI_COLOR = "#57ebd7";

export type Card = {
  id: string;
  col: ColumnId;
  position: number;
  title: string;
  body: string;
  criteria: string;
  version: number;
  updatedBy: string;
  updatedAt: string;
};

export type Comment = {
  id: string;
  cardId: string;
  author: string;
  authorColor: string;
  isAi: boolean;
  body: string;
  createdAt: string;
};

export type Conflict = {
  id: string;
  cardA: string;
  cardB: string;
  summary: string;
  createdAt: string;
};

export type Activity = {
  id: number;
  actor: string;
  actorColor: string;
  kind: string;
  detail: string;
  createdAt: string;
};

export type Member = {
  id: string; // socket id, or AI_ID
  name: string;
  color: string;
  isAi: boolean;
  /** Card the member is editing or the AI is working on. */
  focusCardId: string | null;
  /** What the AI is doing right now, shown on its presence chip. */
  status?: string;
};

export type Cursor = { id: string; x: number; y: number };

export type BoardSnapshot = {
  board: { id: string; name: string };
  cards: Card[];
  comments: Comment[];
  conflicts: Conflict[];
  activity: Activity[];
  members: Member[];
  ai: { mode: "claude" | "rule-based"; model: string | null };
};

export type EditableField = "title" | "body" | "criteria";

export type Ack<T = undefined> = (res: { ok: true; data?: T } | { ok: false; error: string }) => void;

export interface ClientToServer {
  join: (p: { boardId: string; name: string; color: string }, ack: Ack<BoardSnapshot>) => void;
  cursor: (p: { x: number; y: number } | null) => void;
  focus: (p: { cardId: string | null }) => void;
  "card:create": (p: { col: ColumnId; title?: string }, ack: Ack<Card>) => void;
  "card:edit": (p: { id: string; field: EditableField; value: string }) => void;
  "card:move": (p: { id: string; col: ColumnId; position: number }) => void;
  "card:delete": (p: { id: string }) => void;
  "comment:add": (p: { cardId: string; body: string }, ack: Ack) => void;
  "conflict:resolve": (p: { id: string }) => void;
  "ai:criteria": (p: { cardId: string }, ack: Ack) => void;
  "ai:conflicts": (ack: Ack) => void;
}

export interface ServerToClient {
  presence: (members: Member[]) => void;
  cursor: (c: Cursor) => void;
  "cursor:gone": (id: string) => void;
  "card:upsert": (card: Card) => void;
  /** Field-level patch, used for live typing and AI streaming so a card isn't resent per keystroke. */
  "card:field": (p: { id: string; field: EditableField; value: string; version: number; by: string }) => void;
  "card:removed": (id: string) => void;
  "comment:added": (c: Comment) => void;
  /** Streaming AI comment: same id, growing body. */
  "comment:stream": (c: Comment & { done: boolean }) => void;
  "conflicts:set": (c: Conflict[]) => void;
  activity: (a: Activity) => void;
}

export const AI_MENTION = /(^|\s)@(ai|huddle)\b/i;
