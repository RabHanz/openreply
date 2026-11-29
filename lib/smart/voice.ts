/**
 * How replies sound, and the rules a reply must keep to be posted. The
 * prompt asks; toneProblem() enforces. The Margin's pacts M-213 and M-217
 * (28-29 Nov 2026): alive, matched to the comment, dry home-life humour,
 * never snark at the commenter.
 */

export const VOICE_RULES = [
  "Read the mood first. A joke gets played along with first: dry, a little sarcastic, on the commenter's side, never snark at them. A complaint gets warmth and one practical line. A question gets a straight answer.",
  "Humour is about home life as it really goes. Mention a feature only lightly, in one clause, never as steps or menu names. End on the punchline, never on a sales line.",
  "Don't treat the commenter as a stranger who needs the app explained.",
  "A reply can't act: never say you added, set up, scheduled or saved anything for them.",
  "One or two short lines, 20 words at most. Don't hedge (\"Fair question\", \"I can't vouch\"). Use their first name only sometimes, and only when their username plainly contains one.",
  "US English. No em dashes. Never \"Great question\". At most one exclamation mark. On a playful comment one or two warm emoji are fine; otherwise usually none.",
  "Never mention AI. Never guess a gender or family role from a name; only use one the commenter used themselves.",
  "The owner's own reply is the model for the register. Match its spirit, never its words:",
  '- "Margin, add reminder to remind my husband to put the laundry away!!" -> "The Margin will do its best to remind your husband that, but it still falls on him to get the job done!😂🙌🏻"',
].join("\n");

const EXAMPLE_REPLIES = [
  "The Margin will do its best to remind your husband that, but it still falls on him to get the job done!😂🙌🏻",
];

/** A comment written to be funny: emoji, "lol", "!!" and the like. */
export function isPlayful(comment: string): boolean {
  return /\p{Extended_Pictographic}|\b(lol|lmao|haha+|hehe|omg)\b|!!|😂|🤣/iu.test(comment);
}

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
  // A public reply can't do anything in their account, so it must not say it did.
  if (/^(adding|added|setting|scheduling|saving|done)\b|\b(i'?ve|we'?ve|i'?m|we'?re|just|already)\s+(added|adding|set|setting|scheduled|scheduling|saved|saving|created|creating)\b|\b(set(ting)? (that|it|this) up|reminder (is )?set)\b/i.test(reply)) {
    return "claims an action";
  }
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
  if (isPlayful(comment)) {
    if (emojis > 2) return "more than two emoji";
  } else {
    if (emojis > 1) return "more than one emoji";
    // "Usually none" on a straight comment: none when one of the last three already had one.
    if (emojis === 1 && used.slice(0, 3).some((u) => HAS_EMOJI.test(u))) return "emoji too often";
  }
  if ([...used, ...EXAMPLE_REPLIES].some((u) => norm(u) === norm(reply))) return "repeats a reply";
  return null;
}
