import { describe, it, expect, vi } from "vitest";
import { checkReply, pickFallback, writePublicReply } from "../lib/smart/public-reply";

describe("smart public replies", () => {
  it("keeps a short reply and refuses links, long ones and repeats", () => {
    expect(checkReply('{"reply":"Sam, the fridge sheet is in your DMs."}', [])).toBe("Sam, the fridge sheet is in your DMs.");
    expect(checkReply('{"reply":"See https://x.test"}', [])).toBeNull();
    expect(checkReply(`{"reply":"${"word ".repeat(30)}"}`, [])).toBeNull();
    expect(checkReply('{"reply":"Sent! Check your DMs"}', ["sent, check your dms"])).toBeNull();
    expect(checkReply("no json", [])).toBeNull();
  });

  it("falls back to a rotation message the post hasn't had", () => {
    const pool = ["Sent! Check your DMs", "In your inbox now"];
    expect(pickFallback(pool, ["Sent! Check your DMs"], () => 0)).toBe("In your inbox now");
    expect(pickFallback(pool, pool, () => 0)).toBe("Sent! Check your DMs");
    expect(pickFallback([], [])).toBeNull();
  });

  it("gives the model the post, the username and what was used; null when it fails", async () => {
    const call = vi.fn(async () => '{"reply":"Three lines on the fridge, Sam. It\'s in your DMs."}');
    const reply = await writePublicReply(
      { username: "sam.cooks", commentText: "Fridge", postTopic: "The fridge sheet", brandVoice: null, used: ["Sent!"] },
      call
    );
    expect(reply).toContain("Sam");
    const user = (call.mock.calls[0] as unknown as [{ user: string }])[0].user;
    expect(user).toContain("sam.cooks");
    expect(user).toContain("The fridge sheet");
    expect(user).toContain('"Sent!"');
    const failing = vi.fn(async () => {
      throw new Error("429");
    });
    expect(await writePublicReply({ username: null, commentText: "x", postTopic: "", brandVoice: null, used: [] }, failing)).toBeNull();
  });
});

describe("The Margin's tone rules (M-213), enforced after the model", () => {
  const ok = (reply: string, used: string[] = []) => checkReply(JSON.stringify({ reply }), used);
  it("rejects each banned pattern", () => {
    expect(ok("Your fridge sheet is waiting in your DMs.")).not.toBeNull();
    expect(ok("Here it is — check your DMs.")).toBeNull();
    expect(ok("Great question, it's in your DMs.")).toBeNull();
    expect(ok("Sent!! Check your DMs")).toBeNull();
    expect(ok("Sent! Check your DMs!")).toBeNull();
    expect(ok("The app does this too, see your DMs.")).toBeNull();
    expect(ok("Our AI sent it to your DMs.")).toBeNull();
    expect(ok("Sign up for more, it's in your DMs.")).toBeNull();
    expect(ok("Thanks mom, it's in your DMs.")).toBeNull();
    expect(ok("Your favourite sheet is in your DMs.")).toBeNull();
    expect(ok("In your DMs now 🙌✨")).toBeNull();
  });
  it("allows one emoji, but not when one of the last three had one", () => {
    expect(ok("In your DMs now 🙌")).not.toBeNull();
    expect(ok("In your DMs now 🙌", ["Sheet's waiting ✨"])).toBeNull();
  });
});

describe("M-217 voice: matched to the comment", () => {
  it("echoes a role the commenter named, never one guessed from a name", () => {
    const comment = "my husband never knows where anything is";
    expect(checkReply(JSON.stringify({ reply: "He's not alone. Give him one line on the sheet." }), [], comment)).not.toBeNull();
    expect(checkReply(JSON.stringify({ reply: "Thanks mama, it's in your DMs." }), [], "fridge")).toBeNull();
    expect(checkReply(JSON.stringify({ reply: "She'll love it, it's in your DMs." }), [], "fridge")).toBeNull();
  });
  it("names the app only when the comment talks to it, and never AI", () => {
    expect(checkReply(JSON.stringify({ reply: "Margin heard you. Reminders live under the bell." }), [], "Margin, add reminder for trash")).not.toBeNull();
    expect(checkReply(JSON.stringify({ reply: "Margin does this too." }), [], "love this")).toBeNull();
    expect(checkReply(JSON.stringify({ reply: "Our AI loved this one." }), [], "Margin, hi")).toBeNull();
  });
  it("never posts the calibration examples word for word", () => {
    expect(checkReply(JSON.stringify({ reply: "Wednesday 5:48 has a way of finding all of us." }), [], "me every wednesday")).toBeNull();
  });
});

import { answerDm, looksLikeQuestion } from "../lib/smart/dm-answer";
describe("DM questions", () => {
  it("only asks the model about questions, and only from what the account wrote", async () => {
    expect(looksLikeQuestion("how do I print it")).toBe(true);
    expect(looksLikeQuestion("love this")).toBe(false);
    const call = vi.fn(async () => '{"answer":"Yes, it prints on US Letter and A4."}');
    expect(await answerDm({ text: "Does it print on letter paper?", brandVoice: "Printables fit US Letter and A4.", recent: [] }, call)).toBe(
      "Yes, it prints on US Letter and A4."
    );
    expect(await answerDm({ text: "Does it print?", brandVoice: null, recent: [] }, call)).toBeNull();
    const unsure = vi.fn(async () => '{"answer":null}');
    expect(await answerDm({ text: "What's the price?", brandVoice: "We make printables.", recent: [] }, unsure)).toBeNull();
  });
});
