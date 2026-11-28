/**
 * Smart public replies: the answer under someone's comment, written for them.
 * Short (about 12 words), about the post, a light pointer to the DM, their
 * first name only when the username plainly carries one, and never the same
 * words twice on a post. Gemini Flash by default, like the smart DMs; any
 * failure falls back to the campaign's own rotation.
 */
import { callSmartModel, resolveProvider } from "@/lib/smart/llm";

export const MAX_REPLY_WORDS = 14;

export const PUBLIC_REPLY_SYSTEM = `You write the public reply an Instagram account posts under a comment, after it has sent the commenter a DM.
Rules:
- 6 to 12 words. One short sentence, or two very short ones.
- Warm and plain, in the account's voice. No hashtags, no links, no exclamation pile-ups, at most one emoji.
- Mention what the post is about in a few words, then point lightly to the DM (for example "it's in your DMs").
- Use the person's first name only if their username plainly contains a real first name; otherwise use no name.
- Never reuse or closely copy any of the replies listed as already used.
- US English. No em dashes. Never "Great question". At most one exclamation mark.
- Most replies have no emoji; never more than one.
- Never mention an app, AI, a product or a brand, and no sales line.
- Never guess someone's gender or family role from their name (no mom, dad, girl, guy, sis, bro, queen).
Answer with JSON only: {"reply": "..."}`;

const SCHEMA = { type: "object", properties: { reply: { type: "string" } }, required: ["reply"] };
const GEMINI_SCHEMA = { type: "OBJECT", properties: { reply: { type: "STRING" } }, required: ["reply"] };

export type PublicReplyInput = {
  username: string | null | undefined;
  commentText: string;
  postTopic: string;
  brandVoice: string | null | undefined;
  used: string[];
};

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();

// The Margin's tone rules (pact M-213, 28 Nov 2026), enforced here, not only asked for.
const BANNED: { why: string; re: RegExp }[] = [
  { why: "em dash", re: /[\u2014\u2013]/ },
  { why: "Great question", re: /great question/i },
  { why: "stacked exclamation marks", re: /!.*!/ },
  { why: "mentions an app, AI or the brand", re: /\b(app|apps|ai|bot|chatgpt|automated|margin|download|install)\b/i },
  { why: "sales line", re: /\b(sign ?up|subscribe|buy|shop|discount|deal|offer|trial|premium|upgrade|for free|free trial|link in bio)\b/i },
  {
    why: "guesses gender or family role",
    re: /\b(mom|mum|mama|mommy|mother|dad|daddy|papa|father|wife|husband|sister|brother|sis|bro|son|daughter|girl|girls|guy|guys|lady|ladies|sir|ma'?am|queen|king|mrs|mr|grandma|grandpa|auntie|uncle|mama bear|babe|hun|hon)\b/i,
  },
  { why: "UK spelling", re: /\b(colour|favourite|organis|realis|centre|theatre|honour|neighbour|cheers)\w*/i },
];
const EMOJI = /\p{Extended_Pictographic}/gu;
const HAS_EMOJI = /\p{Extended_Pictographic}/u;

/** Why a reply breaks the tone rules, or null when it keeps them. */
export function toneProblem(reply: string, used: string[]): string | null {
  for (const rule of BANNED) if (rule.re.test(reply)) return rule.why;
  const emojis = reply.match(EMOJI)?.length ?? 0;
  if (emojis > 1) return "more than one emoji";
  // "None in most replies": no emoji when one of the last three already had one.
  if (emojis === 1 && used.slice(0, 3).some((u) => HAS_EMOJI.test(u))) return "emoji too often";
  return null;
}

/** The model's reply, if it keeps the rules; null otherwise. */
export function checkReply(raw: string, used: string[]): string | null {
  let reply: string;
  try {
    reply = String((JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as { reply?: unknown }).reply ?? "");
  } catch {
    return null;
  }
  reply = reply.replace(/\s+/g, " ").trim().replace(/^["']|["']$/g, "");
  if (!reply || /https?:|www\.|#/i.test(reply)) return null;
  if (reply.split(" ").length > MAX_REPLY_WORDS) return null;
  if (used.some((u) => norm(u) === norm(reply))) return null;
  if (toneProblem(reply, used)) return null;
  return reply;
}

/** A rotation message the post has not had yet, or any of them once all were used. */
export function pickFallback(pool: string[], used: string[], random: () => number = Math.random): string | null {
  if (pool.length === 0) return null;
  const usedSet = new Set(used.map(norm));
  const fresh = pool.filter((p) => !usedSet.has(norm(p)));
  const from = fresh.length > 0 ? fresh : pool;
  return from[Math.floor(random() * from.length)] ?? null;
}

export async function writePublicReply(input: PublicReplyInput, call = callSmartModel): Promise<string | null> {
  const user = [
    `Account voice: ${input.brandVoice?.trim() || "friendly, calm, plain-spoken"}`,
    `Post is about: ${input.postTopic.slice(0, 400) || "(no caption)"}`,
    `Commenter username: ${input.username ?? "(unknown)"}`,
    `Their comment: ${input.commentText.slice(0, 300)}`,
    `Already used on this post: ${input.used.length ? input.used.map((u) => `"${u}"`).join("; ") : "none"}`,
  ].join("\n");
  try {
    const raw = await call({ provider: resolveProvider(null), system: PUBLIC_REPLY_SYSTEM, user, schema: SCHEMA, geminiSchema: GEMINI_SCHEMA, timeoutMs: 8_000 });
    return checkReply(raw, input.used);
  } catch {
    return null;
  }
}
