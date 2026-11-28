/**
 * Questions in the DMs that no campaign answers: a short, straight answer in
 * the account's voice, from what the account says about itself and nothing
 * else. When the model doesn't know, or isn't available, it stays quiet and
 * the default reply (if any) goes instead.
 */
import { callSmartModel, resolveProvider } from "@/lib/smart/llm";
import { toneProblem, VOICE_RULES } from "@/lib/smart/voice";

const SYSTEM = (brandVoice: string) => `You answer a direct message sent to an Instagram account, as a person on its team.
Answer only from what is written under "Who we are". If that doesn't answer the question, return null.
Two short lines at most, plain, no links.
${VOICE_RULES}
Who we are: ${brandVoice || "(nothing written yet)"}
Answer with JSON only: {"answer": "..." or null}`;

const SCHEMA = { type: "object", properties: { answer: { type: ["string", "null"] } }, required: ["answer"] };
const GEMINI_SCHEMA = { type: "OBJECT", properties: { answer: { type: "STRING", nullable: true } }, required: ["answer"] };

/** Worth asking the model: it reads like a question. */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim().toLowerCase();
  return t.includes("?") || /^(how|what|when|where|why|who|which|can|could|do|does|is|are|will|would|should)\b/.test(t);
}

export async function answerDm(
  input: { text: string; brandVoice: string | null | undefined; recent: string[] },
  call = callSmartModel
): Promise<string | null> {
  if (!looksLikeQuestion(input.text) || !input.brandVoice?.trim()) return null;
  try {
    const raw = await call({
      provider: resolveProvider(null),
      system: SYSTEM(input.brandVoice.trim()),
      user: input.text.slice(0, 1000),
      schema: SCHEMA,
      geminiSchema: GEMINI_SCHEMA,
      timeoutMs: 10_000,
    });
    const parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as { answer?: unknown };
    const answer = typeof parsed.answer === "string" ? parsed.answer.replace(/\s+/g, " ").trim() : "";
    if (!answer || answer.length > 400 || /https?:|www\./i.test(answer)) return null;
    // In a private chat the app may be named; the rest of the voice rules hold.
    return toneProblem(answer, input.recent, `${input.text} margin app`) ? null : answer;
  } catch {
    return null;
  }
}
