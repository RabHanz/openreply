import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockGetMessages, mockSend } = vi.hoisted(() => ({
  mockGetMessages: vi.fn(),
  mockSend: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentWorkspaceId: async () => "ws_1" }));
vi.mock("@/lib/instagram-accounts", () => ({
  getWorkspaceInstagramAccount: async () => ({
    id: "acc_1",
    instagramId: "ig_me",
    username: "me",
    accessToken: "enc",
  }),
}));
vi.mock("@/lib/meta/oauth", () => ({ decryptToken: () => "token" }));
vi.mock("@/lib/meta/client", () => ({
  getConversations: vi.fn(),
  getConversationMessages: mockGetMessages,
  sendDirectMessage: mockSend,
  MetaApiError: class extends Error {},
  plainMetaError: (_e: unknown, f: string) => f,
}));

import { POST } from "@/app/api/instagram/conversations/route";

function post(body: object) {
  return POST(
    new NextRequest("http://x/api/instagram/conversations", {
      method: "POST",
      body: JSON.stringify(body),
    })
  );
}

const body = { conversationId: "c1", recipientId: "ig_them", text: "hi" };

describe("inbox reply", () => {
  beforeEach(() => {
    mockGetMessages.mockReset();
    mockSend.mockReset().mockResolvedValue({ recipient_id: "ig_them", message_id: "m" });
  });

  it("sends while the 24-hour window is open", async () => {
    mockGetMessages.mockResolvedValue([
      { id: "1", from: { id: "ig_them" }, created_time: new Date(Date.now() - 3600_000).toISOString() },
    ]);
    const res = await post(body);
    expect(res.status).toBe(200);
    expect(mockSend).toHaveBeenCalledWith("token", "ig_me", "ig_them", "hi");
  });

  it("refuses once the window has closed, without calling Instagram", async () => {
    mockGetMessages.mockResolvedValue([
      { id: "1", from: { id: "ig_them" }, created_time: new Date(Date.now() - 25 * 3600_000).toISOString() },
      { id: "2", from: { id: "ig_me" }, created_time: new Date().toISOString() },
    ]);
    const res = await post(body);
    expect(res.status).toBe(409);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("refuses a recipient who is not in the conversation", async () => {
    mockGetMessages.mockResolvedValue([
      { id: "1", from: { id: "ig_them" }, created_time: new Date().toISOString() },
    ]);
    const res = await post({ ...body, recipientId: "ig_stranger" });
    expect(res.status).toBe(400);
    expect(mockSend).not.toHaveBeenCalled();
  });
});
