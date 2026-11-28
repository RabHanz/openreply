import { NextRequest, NextResponse } from "next/server";
import { getCurrentWorkspaceId } from "@/lib/auth";
import { getWorkspaceInstagramAccount } from "@/lib/instagram-accounts";
import { getConversationMessages, MetaApiError } from "@/lib/meta/client";
import { decryptToken } from "@/lib/meta/oauth";
import { windowFromMessages, type WindowState } from "@/lib/messaging/window";
import { prisma } from "@/lib/db/client";
import { assignContact, setAutomationPaused } from "@/lib/contacts";

export interface ThreadMessage {
  id: string;
  text: string;
  fromMe: boolean;
  fromUsername: string | null;
  createdTime: string | null;
}

export interface ThreadResponse {
  messages: ThreadMessage[];
  /** Whether a reply can be sent now (Instagram's 24-hour rule). */
  window: WindowState;
  /** Automations are paused for this person (the owner is replying by hand). */
  automationPaused: boolean;
  assignedToUserId: string | null;
}

type RouteProps = { params: Promise<{ id: string }> };

// Message history for a single conversation (20 most recent, chronological).
export async function GET(request: NextRequest, { params }: RouteProps) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  const { id: conversationId } = await params;

  const account = await getWorkspaceInstagramAccount(
    workspaceId,
    request.nextUrl.searchParams.get("instagramAccountId")
  );
  if (!account) {
    return NextResponse.json(
      { success: false, error: "Instagram account not connected." },
      { status: 400 }
    );
  }

  try {
    const accessToken = decryptToken(account.accessToken);
    const raw = await getConversationMessages(accessToken, conversationId);

    // The API returns newest-first; reverse to read top-to-bottom.
    const messages: ThreadMessage[] = raw
      .map((m) => ({
        id: m.id,
        text: m.message ?? "",
        fromMe: m.from?.id === account.instagramId,
        fromUsername: m.from?.username ?? null,
        createdTime: m.created_time ?? null,
      }))
      .reverse();

    const contactId = request.nextUrl.searchParams.get("contactId");
    const contact = contactId
      ? await prisma.contact.findUnique({
          where: {
            instagramAccountId_igsid: {
              instagramAccountId: account.id,
              igsid: contactId,
            },
          },
          select: { automationPaused: true, assignedToUserId: true },
        })
      : null;

    const data: ThreadResponse = {
      messages,
      window: windowFromMessages(messages),
      automationPaused: contact?.automationPaused ?? false,
      assignedToUserId: contact?.assignedToUserId ?? null,
    };
    return NextResponse.json({ success: true, data });
  } catch (err) {
    console.error("[Conversation Messages] Error:", err);
    const message =
      err instanceof MetaApiError ? err.message : "Failed to load messages";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

// Pause or resume automations for the person in this conversation.
export async function PATCH(request: NextRequest) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  let body: {
    instagramAccountId?: string;
    contactId?: string;
    contactUsername?: string | null;
    paused?: boolean;
    assignedToUserId?: string | null;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid request body" },
      { status: 400 }
    );
  }
  const assigning = body.assignedToUserId !== undefined;
  if (!body.contactId || (typeof body.paused !== "boolean" && !assigning)) {
    return NextResponse.json(
      { success: false, error: "A person and an on/off choice are required." },
      { status: 400 }
    );
  }

  const account = await getWorkspaceInstagramAccount(
    workspaceId,
    body.instagramAccountId ?? null
  );
  if (!account) {
    return NextResponse.json(
      { success: false, error: "Instagram account not connected." },
      { status: 400 }
    );
  }

  if (assigning) {
    const assigned = await assignContact(
      workspaceId,
      account.id,
      body.contactId,
      body.assignedToUserId ?? null,
      body.contactUsername
    );
    if (!assigned) {
      return NextResponse.json({ success: false, error: "That person is not in this workspace." }, { status: 400 });
    }
    return NextResponse.json({ success: true, data: assigned });
  }

  const result = await setAutomationPaused(
    account.id,
    body.contactId,
    body.paused as boolean,
    body.contactUsername
  );
  return NextResponse.json({ success: true, data: result });
}
