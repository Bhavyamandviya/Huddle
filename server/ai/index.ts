import { ClaudeTeammate } from "./claude";
import { DemoTeammate } from "./demo";
import type { Teammate } from "./types";

/**
 * HUDDLE_AI=demo forces the scripted teammate; HUDDLE_AI=claude forces Claude (use this with an
 * `ant auth login` sign-in, which needs no env var). Otherwise Claude runs when a key is set.
 */
export function aiConfig() {
  const mode = process.env.HUDDLE_AI?.toLowerCase();
  const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  return mode === "claude" || (mode !== "demo" && hasKey)
    ? { mode: "claude" as const, model: process.env.HUDDLE_MODEL || "claude-opus-5-6" }
    : { mode: "demo" as const, model: null };
}

export function pickTeammate(): Teammate {
  const cfg = aiConfig();
  return cfg.mode === "claude" ? new ClaudeTeammate(cfg.model) : new DemoTeammate();
}
