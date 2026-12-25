import { ClaudeTeammate } from "./claude";
import { RuleBasedTeammate } from "./rule-based";
import type { Teammate } from "./types";

/**
 * HUDDLE_AI=rule-based (or its old name, demo) forces the rule-based teammate; HUDDLE_AI=claude forces Claude (use this with an
 * `ant auth login` sign-in, which needs no env var). Otherwise Claude runs when a key is set.
 */
export function aiConfig() {
  const mode = process.env.HUDDLE_AI?.toLowerCase();
  const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  return mode === "claude" || (mode !== "rule-based" && mode !== "demo" && hasKey)
    ? { mode: "claude" as const, model: process.env.HUDDLE_MODEL || "claude-opus-5-6" }
    : { mode: "rule-based" as const, model: null };
}

export function pickTeammate(): Teammate {
  const cfg = aiConfig();
  return cfg.mode === "claude" ? new ClaudeTeammate(cfg.model) : new RuleBasedTeammate();
}
