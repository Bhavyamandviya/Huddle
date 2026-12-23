import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Card, Comment } from "../../src/shared/protocol";
import { cardDigest, type BoardContext, type FoundConflict, type OnText, type Teammate } from "./types";

const SYSTEM = `You are Huddle AI, a senior product engineer who sits on a team's spec board as a collaborator.
Teammates write short product specs on cards; you help make them buildable and testable.
Be concrete and brief. Never invent product facts that contradict a card; if something is missing, say what is missing.
Plain text only: no markdown headings, no bold, no code fences.`;

// Server-side refusal fallback: if a request is declined in a category with a recommended
// fallback model, the API re-serves it inside the same call.
const FALLBACK: { betas: Anthropic.Beta.AnthropicBeta[]; fallbacks: "default" } = {
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
};

const ConflictList = z.object({
  conflicts: z.array(z.object({ card_a: z.string(), card_b: z.string(), summary: z.string() })),
});

export class ClaudeTeammate implements Teammate {
  readonly mode = "claude" as const;
  private client = new Anthropic();
  constructor(readonly model: string) {}

  /** Stream plain text, reporting the growing string to the caller. */
  private async streamText(prompt: string, effort: "low" | "medium", onText: OnText) {
    const stream = this.client.beta.messages.stream({
      model: this.model,
      max_tokens: 4000,
      ...FALLBACK,
      output_config: { effort },
      system: SYSTEM,
      messages: [{ role: "user", content: prompt }],
    });
    let full = "";
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        full += event.delta.text;
        onText(full);
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal") throw new Error("Claude declined this request.");
    return full.trim();
  }

  draftCriteria(card: Card, ctx: BoardContext, onText: OnText) {
    const others = ctx.cards.filter((c) => c.id !== card.id).map(cardDigest).join("\n\n");
    const prompt = `Board: ${ctx.boardName}

Other cards on the board (for consistency; don't repeat their criteria):
${others || "(none)"}

Write acceptance criteria for this card:
${cardDigest(card)}

Rules:
- 4 to 6 criteria, one per line, each starting with "- ".
- Use "Given ..., when ..., then ..." and make every outcome observable and testable (numbers, states, messages).
- Include at least one edge case or failure path.
- If the existing criteria field has useful lines, keep their intent.
- Output only the list.`;
    return this.streamText(prompt, "medium", onText);
  }

  async findConflicts(ctx: BoardContext): Promise<FoundConflict[]> {
    if (ctx.cards.length < 2) return [];
    const ids = new Set(ctx.cards.map((c) => c.id));
    const response = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: 8000,
      ...FALLBACK,
      system: SYSTEM,
      output_config: {
        effort: "medium",
        format: {
          type: "json_schema",
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["conflicts"],
            properties: {
              conflicts: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["card_a", "card_b", "summary"],
                  properties: {
                    card_a: { type: "string", description: "id of the first card" },
                    card_b: { type: "string", description: "id of the second card" },
                    summary: {
                      type: "string",
                      description: "One sentence naming the contradiction and quoting the clashing values.",
                    },
                  },
                },
              },
            },
          },
        },
      },
      messages: [
        {
          role: "user",
          content: `Find pairs of cards whose specs or acceptance criteria contradict each other: different numbers for the same limit or duration, policies that can't both hold, or flows that make another card impossible. Ignore cards that merely overlap. Return an empty list if there are none.

${ctx.cards.map(cardDigest).join("\n\n")}`,
        },
      ],
    });
    if (response.stop_reason === "refusal") throw new Error("Claude declined this request.");
    if (response.stop_reason === "schema_enforcement_failed") throw new Error("Conflict check returned malformed output; try again.");
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const parsed = ConflictList.parse(JSON.parse(text));
    return parsed.conflicts
      .filter((c) => ids.has(c.card_a) && ids.has(c.card_b) && c.card_a !== c.card_b)
      .map((c) => ({ cardA: c.card_a, cardB: c.card_b, summary: c.summary }));
  }

  reply(card: Card, thread: Comment[], ctx: BoardContext, onText: OnText) {
    const byId = new Map(ctx.cards.map((c) => [c.id, c.title]));
    const conflicts = ctx.conflicts
      .map((c) => `- "${byId.get(c.cardA)}" vs "${byId.get(c.cardB)}": ${c.summary}`)
      .join("\n");
    const prompt = `Board: ${ctx.boardName}
All cards:
${ctx.cards.map((c) => `- [${c.col}] ${c.title}`).join("\n")}

Open conflicts:
${conflicts || "(none)"}

You were @mentioned on this card:
${cardDigest(card)}

Comment thread, oldest first:
${thread.map((m) => `${m.author}: ${m.body}`).join("\n")}

Reply to the latest comment as a teammate would in a thread: under 120 words, specific to this card and board. Address the person by name.`;
    return this.streamText(prompt, "low", onText);
  }
}
