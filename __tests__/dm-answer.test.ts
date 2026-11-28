import { describe, it, expect, vi, afterEach } from "vitest";
import { decideDm, HANDOFF_REPLY, isSensitive, pickSections, splitDocs } from "../lib/smart/dm-answer";

const DOCS = `# The Margin
intro text that is long enough to count as a section of the docs here.
## Shopping lists
Shared shopping lists sync across the household. Tick items off from any phone. See https://themarginapp.com/docs/shopping
## Chores
Chores can rotate between family members weekly. See https://themarginapp.com/docs/chores`;

afterEach(() => vi.unstubAllGlobals());

describe("DM assistant", () => {
  it("hands sensitive topics to a person without asking a model", async () => {
    expect(isSensitive("I was charged twice, I want a refund")).toBe(true);
    expect(isSensitive("how do shopping lists work")).toBe(false);
    const call = vi.fn();
    expect(await decideDm({ text: "please delete my account", brand: "The Margin", knowledgeUrl: null, recent: [] }, call)).toEqual({
      category: "sensitive",
      reply: HANDOFF_REPLY,
      docsUrl: null,
    });
    expect(call).not.toHaveBeenCalled();
  });

  it("finds the docs section that matches the question", () => {
    const sections = splitDocs(DOCS, "https://themarginapp.com/docs");
    expect(pickSections(sections, "can chores rotate between the kids?")[0].url).toBe("https://themarginapp.com/docs/chores");
  });

  it("answers from the docs, keeps only docs links, and never claims to be human", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(DOCS, { status: 200 })));
    const answer = vi.fn(async () =>
      JSON.stringify({ category: "question", reply: "Yes, chores can rotate weekly. https://evil.test", docsUrl: "https://themarginapp.com/docs/chores" })
    );
    const out = await decideDm({ text: "Can chores rotate weekly?", brand: "The Margin", knowledgeUrl: "https://themarginapp.com/llms-full.txt", recent: [] }, answer);
    expect(out?.reply).toBe("Yes, chores can rotate weekly. https://themarginapp.com/docs/chores");
    const human = vi.fn(async () => JSON.stringify({ category: "chat", reply: "I'm a real person, promise." }));
    expect((await decideDm({ text: "are you a bot", brand: "The Margin", knowledgeUrl: null, recent: [] }, human))?.reply).toBeNull();
    const spam = vi.fn(async () => JSON.stringify({ category: "spam", reply: "Buy followers" }));
    expect(await decideDm({ text: "cheap followers here", brand: "The Margin", knowledgeUrl: null, recent: [] }, spam)).toEqual({
      category: "spam",
      reply: null,
      docsUrl: null,
    });
  });
});
