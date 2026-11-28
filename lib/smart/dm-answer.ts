/**
 * Messages people send the account directly that no campaign answers
 * (The Margin's pacts M-218/M-219, 29 Nov 2026):
 *
 *   question  -> a short answer from the account's own docs (knowledgeUrl),
 *                with the docs page it came from; never a feature the docs don't describe
 *   feedback  -> a bug, a feature request, "it didn't work": thanks, at most one
 *                clarifying question, and an outgoing "dm_feedback" event to relay
 *   sensitive -> billing, access, refunds, privacy or deletion, legal, press,
 *                partnerships, anything angry: only HANDOFF_REPLY, and a
 *                "dm_escalation" event at once
 *   spam      -> nothing
 *
 * Sensitive topics are caught by words before any model call, so they never
 * depend on a model's judgement. It may say it is the brand; it never claims to
 * be a human.
 */
import { callSmartModel, resolveProvider } from "@/lib/smart/llm";
import { toneProblem, VOICE_RULES } from "@/lib/smart/voice";

export const HANDOFF_REPLY = "Thanks, I'm getting a person on this.";

export type DmCategory = "question" | "feedback" | "sensitive" | "spam" | "chat";
export type DmDecision = { category: DmCategory; reply: string | null; docsUrl: string | null };

const SENSITIVE =
  /\b(bill(ed|ing)?|charg(e|ed|ing)|refund|invoice|subscription|cancel|payment|card|paid|money back|password|log ?in|locked out|can'?t (sign|log) in|account (access|hacked)|hacked|delete (my|the) (account|data)|deletion|privacy|gdpr|my data|lawyer|legal|sue|court|press|journalist|reporter|interview|partner(ship)?|collab(oration)?|sponsor|affiliate|scam|furious|angry|unacceptable|ridiculous|worst|wtf|terrible)\b/i;

/** Topics a person must handle, caught before any model sees them. */
export function isSensitive(text: string): boolean {
  return SENSITIVE.test(text);
}

// ------------------------------------------------------------ docs ------
type Section = { title: string; body: string; url: string | null };
let docsCache: { url: string; at: number; sections: Section[] } | null = null;

/** Split the docs on "## " headings; each keeps the first docs link inside it. */
export function splitDocs(text: string, fallbackUrl: string): Section[] {
  return text
    .split(/\n(?=## )/)
    .map((chunk) => {
      const title = chunk.split("\n", 1)[0].replace(/^#+\s*/, "").trim();
      const link = chunk.match(/https:\/\/[^\s)]+\/docs\/[^\s)]*/)?.[0] ?? null;
      return { title, body: chunk.slice(0, 6000), url: link ?? fallbackUrl };
    })
    .filter((s) => s.body.trim().length > 40);
}

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);

/** The few sections that share the most words with the question. */
export function pickSections(sections: Section[], question: string, budget = 12_000): Section[] {
  const q = words(question);
  const scored = sections
    .map((s) => {
      const w = words(`${s.title} ${s.title} ${s.body}`);
      let score = 0;
      for (const t of q) if (w.has(t)) score += 1;
      return { s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const out: Section[] = [];
  let used = 0;
  for (const { s } of scored) {
    if (used + s.body.length > budget) break;
    out.push(s);
    used += s.body.length;
  }
  return out;
}

async function loadDocs(url: string): Promise<Section[]> {
  if (docsCache && docsCache.url === url && Date.now() - docsCache.at < 3600_000) return docsCache.sections;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`docs ${res.status}`);
  const sections = splitDocs(await res.text(), url.replace(/\/llms(-full)?\.txt$/, "/docs"));
  docsCache = { url, at: Date.now(), sections };
  return sections;
}

// ----------------------------------------------------------- model ------
const SYSTEM = (brand: string, docs: Section[]) => `You answer direct messages sent to the Instagram account of ${brand}.
Sort the message, then reply:
- question: answer in one or two short lines, only from the DOCS below, and end with the docs link you used. If the docs don't answer it, say you'll check and someone will follow up; never promise or describe a feature the docs don't.
- feedback (a bug, a feature request, "it didn't work"): thank them, and ask one clarifying question only if you need it.
- chat: a short friendly line, or null if nothing is needed.
- spam (bots, promotion, gibberish): null.
You may say you are ${brand}. Never claim to be a human or a person.
${VOICE_RULES}
DOCS:
${docs.map((d) => `### ${d.title} (${d.url})\n${d.body}`).join("\n\n") || "(none matched)"}
Answer with JSON only: {"category": "question"|"feedback"|"chat"|"spam", "reply": string or null, "docsUrl": string or null}`;

const SCHEMA = {
  type: "object",
  properties: { category: { type: "string" }, reply: { type: ["string", "null"] }, docsUrl: { type: ["string", "null"] } },
  required: ["category", "reply"],
};
const GEMINI_SCHEMA = {
  type: "OBJECT",
  properties: {
    category: { type: "STRING", enum: ["question", "feedback", "chat", "spam"] },
    reply: { type: "STRING", nullable: true },
    docsUrl: { type: "STRING", nullable: true },
  },
  required: ["category", "reply"],
};

const CLAIMS_HUMAN = /\b(i am|i'm|im) (a |an )?(real )?(human|person|team member)\b/i;

export async function decideDm(
  input: { text: string; brand: string; knowledgeUrl: string | null | undefined; recent: string[] },
  call = callSmartModel
): Promise<DmDecision | null> {
  const text = input.text.trim();
  if (!text) return null;
  if (isSensitive(text)) return { category: "sensitive", reply: HANDOFF_REPLY, docsUrl: null };
  let docs: Section[] = [];
  if (input.knowledgeUrl) docs = pickSections(await loadDocs(input.knowledgeUrl).catch(() => []), text);
  const raw = await call({
    provider: resolveProvider(null),
    system: SYSTEM(input.brand, docs),
    user: text.slice(0, 1500),
    schema: SCHEMA,
    geminiSchema: GEMINI_SCHEMA,
    timeoutMs: 15_000,
  });
  const parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as {
    category?: string;
    reply?: unknown;
    docsUrl?: unknown;
  };
  const category = (["question", "feedback", "chat", "spam"].includes(parsed.category ?? "") ? parsed.category : "chat") as DmCategory;
  if (category === "spam") return { category, reply: null, docsUrl: null };
  let reply = typeof parsed.reply === "string" ? parsed.reply.replace(/\s+/g, " ").trim() : "";
  // Only links that came from the docs, so it can't send people somewhere invented.
  const allowed = new Set(docs.map((d) => d.url));
  const docsUrl = typeof parsed.docsUrl === "string" && allowed.has(parsed.docsUrl) ? parsed.docsUrl : null;
  for (const link of reply.match(/https?:\/\/\S+/g) ?? []) {
    if (!allowed.has(link.replace(/[).,]+$/, ""))) reply = reply.replace(link, "").trim();
  }
  if (!reply || reply.length > 600 || CLAIMS_HUMAN.test(reply)) return { category, reply: null, docsUrl };
  // In a private chat the brand may be named; the rest of the voice rules hold.
  if (toneProblem(reply.replace(/https?:\/\/\S+/g, ""), input.recent, `${text} margin app`)) return { category, reply: null, docsUrl };
  if (docsUrl && !reply.includes(docsUrl)) reply = `${reply} ${docsUrl}`;
  return { category, reply, docsUrl };
}
