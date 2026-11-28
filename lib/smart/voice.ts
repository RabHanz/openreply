/**
 * How replies sound, and the rules a reply must keep to be posted. The
 * prompt asks; toneProblem() enforces. The Margin's pacts M-213 and M-217
 * (28-29 Nov 2026): alive, matched to the comment, dry home-life humour,
 * never snark at the commenter.
 */

export const VOICE_RULES = [
  "Read the mood first. A joke gets a dry joke back. A complaint gets warmth and one practical line. A question gets a straight answer.",
  "Humour is dry and observational, about home life: the rolls nobody claimed, the one person who knows where the spare key is, the dish soap at one inch. Quirky, never snark at the commenter.",
  "One or two short lines, 20 words at most. Don't hedge (\"Fair question\", \"I can't vouch\"): answer, or point to the DMs in a few words. Use their first name only sometimes, and only when their username plainly contains one.",
  "US English. No em dashes. Never \"Great question\". At most one exclamation mark. Most replies have no emoji; never more than one.",
  "Never mention AI. Never a sales line in public. Never guess a gender or family role from a name; only use one the commenter used themselves.",
  "If the comment talks to the app (\"Margin, add a reminder...\"), reply in kind and point to the real feature, briefly.",
  "Examples of the register, never to be copied word for word:",
  '- "the wifi password is on a post-it that fell behind the fridge in 2019" -> "Classic. The fridge always wins. Sending you the sheet so it has a second home."',
  '- "this is literally me every wednesday" -> "Wednesday 5:48 has a way of finding all of us."',
  '- "my husband never knows where anything is" -> "He\'s in good company. Put him in charge of one line on the sheet."',
  '- "how do I get the printable?" -> "Comment FRIDGE and it\'s in your DMs in a few seconds."',
].join("\n");

const EXAMPLE_REPLIES = [
  "Classic. The fridge always wins. Sending you the sheet so it has a second home.",
  "Wednesday 5:48 has a way of finding all of us.",
  "He's in good company. Put him in charge of one line on the sheet.",
  "Comment FRIDGE and it's in your DMs in a few seconds.",
];

const ROLE_WORDS =
  /\b(mom|mum|mama|mommy|mother|dad|daddy|papa|father|wife|husband|sister|brother|sis|bro|son|daughter|girl|girls|guy|guys|lady|ladies|sir|ma'?am|queen|king|mrs|mr|grandma|grandpa|auntie|uncle|babe|hun|hon|he|him|his|she|her|hers)\b/gi;
const EMOJI = /\p{Extended_Pictographic}/gu;
const HAS_EMOJI = /\p{Extended_Pictographic}/u;
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();

/**
 * Why a reply breaks the rules, or null when it keeps them. `comment` is what
 * the person wrote: a role word or the app's name they used themselves may be
 * echoed back; anything else is a guess and is refused.
 */
export function toneProblem(reply: string, used: string[], comment = ""): string | null {
  if (reply.split(/\s+/).length > 30) return "too long";
  if (/[—–]/.test(reply)) return "em dash";
  if (/great question/i.test(reply)) return "Great question";
  if (/!.*!/.test(reply)) return "stacked exclamation marks";
  // Asked about AI tools ("can I use it with Claude?"), the answer may name them; otherwise never.
  const askedAboutAi = /\b(ai|claude|chatgpt|gpt|gemini|mcp|bot)\b/i.test(comment);
  if (!askedAboutAi && /\b(ai|a\.i\.|bot|chatgpt|claude|gemini|automated|algorithm)\b/i.test(reply)) return "mentions AI";
  if (/\b(sign ?up|subscribe|buy|shop now|discount|deal|offer|trial|premium|upgrade|download|install|link in bio)\b/i.test(reply)) {
    return "sales line";
  }
  const talksToApp = /\b(margin|app)\b/i.test(comment);
  if (!talksToApp && /\b(app|margin)\b/i.test(reply)) return "mentions the app";
  const theirs = new Set((comment.match(ROLE_WORDS) ?? []).map((w) => w.toLowerCase()));
  // "he/him/his" may follow from a role the commenter named ("my husband").
  const namedSomeone = /\b(husband|wife|son|daughter|brother|sister|mom|mum|dad|boyfriend|girlfriend|partner|kid|kids)\b/i.test(comment);
  for (const w of reply.match(ROLE_WORDS) ?? []) {
    const word = w.toLowerCase();
    if (theirs.has(word)) continue;
    if (namedSomeone && /^(he|him|his|she|her|hers)$/.test(word)) continue;
    return "guesses gender or family role";
  }
  if (/\b(colour|favourite|organis|realis|centre|theatre|honour|neighbour|cheers)\w*/i.test(reply)) return "UK spelling";
  const emojis = reply.match(EMOJI)?.length ?? 0;
  if (emojis > 1) return "more than one emoji";
  // "Usually none": no emoji when one of the last three already had one.
  if (emojis === 1 && used.slice(0, 3).some((u) => HAS_EMOJI.test(u))) return "emoji too often";
  if ([...used, ...EXAMPLE_REPLIES].some((u) => norm(u) === norm(reply))) return "repeats a reply";
  return null;
}
