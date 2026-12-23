import type { Card, Comment, Conflict } from "../../src/shared/protocol";

export type BoardContext = {
  boardName: string;
  cards: Card[];
  conflicts: Conflict[];
};

export type FoundConflict = { cardA: string; cardB: string; summary: string };

/** Called with the full text so far each time more arrives. */
export type OnText = (full: string) => void;

/**
 * The AI collaborator. Two implementations: Claude (streams from the Messages API) and a scripted
 * heuristic teammate for running the demo without keys. The server treats both identically.
 */
export interface Teammate {
  readonly mode: "claude" | "demo";
  readonly model: string | null;
  draftCriteria(card: Card, ctx: BoardContext, onText: OnText): Promise<string>;
  findConflicts(ctx: BoardContext): Promise<FoundConflict[]>;
  reply(card: Card, thread: Comment[], ctx: BoardContext, onText: OnText): Promise<string>;
}

export function cardDigest(c: Card) {
  return [
    `id: ${c.id}`,
    `column: ${c.col}`,
    `title: ${c.title || "(untitled)"}`,
    `spec: ${c.body.trim() || "(empty)"}`,
    `acceptance criteria: ${c.criteria.trim() || "(none yet)"}`,
  ].join("\n");
}
