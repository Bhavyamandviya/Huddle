import type { Card, Comment } from "../../src/shared/protocol";
import type { BoardContext, FoundConflict, OnText, Teammate } from "./types";

// A scripted teammate for running Huddle with no API key. It is deliberately rule-based and
// says so in the UI: it reads the card text with regexes and templates, then "types" the result
// at a human-ish pace so the live-streaming path is exercised exactly as it is with Claude.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function typeOut(text: string, onText: OnText) {
  await sleep(700); // "thinking"
  const tokens = text.match(/\S+\s*/g) ?? [];
  let full = "";
  for (const t of tokens) {
    full += t;
    onText(full);
    await sleep(28 + Math.random() * 40);
  }
  return text;
}

const lower = (s: string) => s.toLowerCase();
const clean = (s: string) => s.replace(/\s+/g, " ").trim().replace(/[.;:]$/, "");

function actorOf(text: string) {
  const t = lower(text);
  if (/\badmin/.test(t)) return "an admin";
  if (/\bguest|visitor|anonymous/.test(t)) return "a guest";
  if (/\bcustomer|buyer|shopper/.test(t)) return "a customer";
  if (/\bowner\b/.test(t)) return "a workspace owner";
  return "a signed-in user";
}

function requirementSentences(body: string) {
  return body
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => clean(s.replace(/^[-*•]\s*/, "")))
    .filter((s) => s.length > 12 && /\b(must|should|can|will|allow|require|only|never|within|at most|up to|limit)\b/i.test(s));
}

/** Turn "Users can export invoices as CSV" into "the user can export invoices as CSV". */
function asOutcome(s: string) {
  const t = s.replace(/\bshould\b/gi, "must");
  return t.charAt(0).toLowerCase() + t.slice(1);
}

const EDGE_RULES: { test: RegExp; line: (actor: string) => string }[] = [
  {
    test: /\b(limit|at most|up to|max(imum)?)\b|\d+\s*(seats|users|projects|files|mb|gb|items)/i,
    line: (a) => `Given ${a} has reached the limit, when they try to add one more, then the action is blocked and the message names the limit and how to raise it`,
  },
  {
    test: /\b(email|notify|notification|digest)\b/i,
    line: () => `Given the email provider is unavailable, when a notification is due, then it is retried with backoff and is never sent twice`,
  },
  {
    test: /\b(delete|remove|erase|purge)\b/i,
    line: (a) => `Given ${a} confirms a deletion, when it completes, then an audit entry records who deleted what and when (UTC)`,
  },
  {
    test: /\b(password|sign[ -]?in|log ?in|session|2fa|mfa)\b/i,
    line: () => `Given 5 failed sign-in attempts within 10 minutes, when a 6th is made, then the account is rate-limited for 15 minutes and the owner is emailed`,
  },
  {
    test: /\b(checkout|payment|card|invoice|refund)\b/i,
    line: (a) => `Given ${a}'s card is declined, when they submit payment, then no order is created and they can retry with another method`,
  },
  {
    test: /\b(export|csv|download|report)\b/i,
    line: () => `Given more than 50,000 rows, when an export is requested, then it is generated in the background and a download link is delivered when ready`,
  },
  {
    test: /\b(upload|attachment|file|image)\b/i,
    line: () => `Given a file over the size limit or of an unsupported type, when it is uploaded, then it is rejected before upload starts with the allowed types listed`,
  },
  {
    test: /\b(search|filter)\b/i,
    line: () => `Given a query with no matches, when results load, then an empty state suggests clearing filters`,
  },
];

function ruleCriteria(card: Card) {
  const text = `${card.title}. ${card.body}`;
  const actor = actorOf(text);
  const feature = clean(card.title || "this feature").toLowerCase();
  const reqs = requirementSentences(card.body).slice(0, 4);
  const lines = reqs.map((r) => `- Given ${actor} is using ${feature}, then ${asOutcome(r)}`);
  if (lines.length === 0) {
    lines.push(`- Given ${actor} opens ${feature}, when it loads, then the primary action is visible without scrolling and works with keyboard only`);
  }
  for (const rule of EDGE_RULES) {
    if (lines.length >= 6) break;
    if (rule.test.test(text)) lines.push(`- ${rule.line(actor)}`);
  }
  if (lines.length < 4) {
    lines.push(`- Given the server returns an error, when ${actor} retries, then no partial data is saved and the error says what to do next`);
  }
  if (lines.length < 4) {
    lines.push(`- Given ${actor} on a 360px-wide screen, when they use ${feature}, then every control is reachable without horizontal scrolling`);
  }
  return lines.join("\n");
}

// --- conflict rules --------------------------------------------------------------------------

const DURATION = /(\d+)\s*(minute|min|hour|hr|day|week|month|year)s?\b/gi;
const UNIT_MINUTES: Record<string, number> = { minute: 1, min: 1, hour: 60, hr: 60, day: 1440, week: 10080, month: 43200, year: 525600 };

const TOPICS: { name: string; test: RegExp }[] = [
  { name: "session length", test: /\b(sessions?|signed in|stay logged|log(ged)? out|inactiv|remember me)\b/i },
  { name: "data retention", test: /\b(retain|retention|keep|purge|delete[sd]?|erase)\b[^.]*\b(data|account|records|logs|invoices)\b/i },
  { name: "invite expiry", test: /\binvit(e|ation)s?\b[^.]*\bexpire/i },
];

const OPPOSITES: { name: string; a: RegExp; b: RegExp }[] = [
  { name: "account requirement at checkout", a: /guest checkout|without (an |creating an )?account/i, b: /\brequires? (an |a verified |a signed-in )?account|must (have|create) an account|(account|sign[ -]?in) (is )?required/i },
  { name: "deletion vs retention", a: /delete[sd]?\b[^.]*\b(immediately|right away|within \d+ (hour|day)s?)/i, b: /\b(retain(ed)?|kept|keep|archived?)\b[^.]*\b\d+\s*(day|month|year)s?/i },
  { name: "visibility", a: /\b(public by default|anyone with the link)\b/i, b: /\b(private by default|invite-only|only (workspace |team )?members)\b/i },
  { name: "notification default", a: /\b(on|enabled|sent) by default\b/i, b: /\b(opt-?in|off by default|disabled by default)\b/i },
];

function snippet(text: string, re: RegExp) {
  const m = text.match(re);
  if (!m || m.index === undefined) return "";
  const start = text.lastIndexOf(".", m.index) + 1;
  const endDot = text.indexOf(".", m.index + m[0].length);
  const s = clean(text.slice(start, endDot === -1 ? undefined : endDot));
  return s.length > 120 ? `${s.slice(0, 117).replace(/\s+\S*$/, "")}…` : s;
}

function durations(text: string) {
  return [...text.matchAll(DURATION)].map((m) => ({
    raw: m[0],
    minutes: Number(m[1]) * UNIT_MINUTES[m[2].toLowerCase()],
  }));
}

function ruleConflicts(cards: Card[]): FoundConflict[] {
  const out: FoundConflict[] = [];
  const full = (c: Card) => `${c.body} ${c.criteria} ${c.title}.`;
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const A = cards[i], B = cards[j];
      const ta = full(A), tb = full(B);
      let found: string | null = null;

      for (const topic of TOPICS) {
        if (found) break;
        if (!topic.test.test(ta) || !topic.test.test(tb)) continue;
        const da = durations(snippet(ta, topic.test) || ta);
        const db = durations(snippet(tb, topic.test) || tb);
        if (da.length && db.length && da[0].minutes !== db[0].minutes) {
          found = `Different ${topic.name}: "${A.title}" says ${da[0].raw}, "${B.title}" says ${db[0].raw}.`;
        }
      }
      for (const o of OPPOSITES) {
        if (found) break;
        const ab = o.a.test(ta) && o.b.test(tb);
        const ba = o.b.test(ta) && o.a.test(tb);
        if (ab || ba) {
          const [x, y] = ab ? [snippet(ta, o.a), snippet(tb, o.b)] : [snippet(ta, o.b), snippet(tb, o.a)];
          found = `Contradicting ${o.name}: "${x}" vs "${y}".`;
        }
      }
      if (found) out.push({ cardA: A.id, cardB: B.id, summary: found });
    }
  }
  return out;
}

// --- replies ---------------------------------------------------------------------------------

const VAGUE = /\b(fast|quick(ly)?|simple|easy|intuitive|seamless|user-friendly|etc|some|many|soon|robust|scalable)\b/gi;

function ruleReply(card: Card, thread: Comment[], ctx: BoardContext) {
  const last = [...thread].reverse().find((c) => !c.isAi);
  const who = last?.author.split(" ")[0] ?? "there";
  const q = lower(last?.body ?? "");
  const title = (id: string) => ctx.cards.find((c) => c.id === id)?.title ?? "a deleted card";

  if (/conflict|contradict|clash|consistent|disagree|tension|which (one|wins)|\bvs\.?\b/.test(q)) {
    const mine = ctx.conflicts.filter((c) => c.cardA === card.id || c.cardB === card.id);
    if (!ctx.conflicts.length) return `${who}, I don't see open conflicts right now. Run "Check conflicts" after the next round of edits and I'll look again.`;
    const list = (mine.length ? mine : ctx.conflicts).slice(0, 3).map((c) => `• ${title(c.cardA)} ↔ ${title(c.cardB)}: ${c.summary}`).join("\n");
    return `${who}, ${mine.length ? "this card is in" : "this card is clear, but the board has"} ${mine.length || ctx.conflicts.length} open conflict(s):\n${list}\nI'd decide which rule wins in one card and link the other card to that decision.`;
  }
  if (/status|summar|where are we|progress|overview/.test(q)) {
    const by = (col: string) => ctx.cards.filter((c) => c.col === col).length;
    const missing = ctx.cards.filter((c) => !c.criteria.trim());
    return `${who}, quick read of the board: ${by("draft")} drafting, ${by("review")} in review, ${by("ready")} ready to build. ${missing.length} card(s) still have no acceptance criteria${missing.length ? ` (${missing.slice(0, 3).map((c) => `"${c.title}"`).join(", ")})` : ""}. ${ctx.conflicts.length} open conflict(s).`;
  }
  if (/criteria|acceptance|test|qa/.test(q)) {
    return card.criteria.trim()
      ? `${who}, this card has ${card.criteria.split("\n").filter(Boolean).length} criteria. The weakest spot is the failure path; I'd add what the user sees when the request errors. Hit "Draft criteria" and I'll rewrite them in place.`
      : `${who}, no criteria yet. Hit "Draft criteria" on this card and I'll write Given/When/Then lines live, covering the happy path plus one failure case.`;
  }
  if (/estimate|size|effort|how long|points/.test(q)) {
    const n = card.criteria.split("\n").filter(Boolean).length + requirementSentences(card.body).length;
    const size = n <= 3 ? "S (a day or two)" : n <= 6 ? "M (about a week)" : "L (split it)";
    return `${who}, rough size: ${size}, based on ${n} requirement(s) and criteria. That's a heuristic, not a promise; the team's call wins.`;
  }
  const vague = [...new Set((card.body.match(VAGUE) ?? []).map(lower))];
  const reqs = requirementSentences(card.body).length;
  return `${who}, reading "${card.title}": ${reqs} testable requirement(s) in the spec.${vague.length ? ` These words need a number or example before QA can check them: ${vague.map((v) => `"${v}"`).join(", ")}.` : " The spec is concrete enough to test."}${card.criteria.trim() ? "" : " It has no acceptance criteria yet, so I'd start there."}`;
}

export class RuleBasedTeammate implements Teammate {
  readonly mode = "rule-based" as const;
  readonly model = null;

  draftCriteria(card: Card, _ctx: BoardContext, onText: OnText) {
    return typeOut(ruleCriteria(card), onText);
  }

  async findConflicts(ctx: BoardContext) {
    await sleep(900);
    return ruleConflicts(ctx.cards);
  }

  reply(card: Card, thread: Comment[], ctx: BoardContext, onText: OnText) {
    return typeOut(ruleReply(card, thread, ctx), onText);
  }
}
