import { NextRequest, NextResponse } from "next/server";
import { getCurrentWorkspaceId } from "@/lib/auth";
import { prisma } from "@/lib/db/client";

export const dynamic = "force-dynamic";

export interface SmartReplyItem {
  id: string;
  automationName: string;
  commenterName: string | null;
  commentText: string;
  category: string;
  source: string;
  provider: string | null;
  publicReply: string | null;
  dmOpener: string | null;
  sendResource: boolean;
  status: string;
  note: string | null;
  createdAt: string;
}

// Every Smart-reply decision for an account, newest first, for the inbox audit
// and the approval queue.
export async function GET(request: NextRequest) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const accountId = request.nextUrl.searchParams.get("instagramAccountId");
  const rows = await prisma.smartReply.findMany({
    where: {
      workspaceId,
      ...(accountId && accountId !== "all" ? { instagramAccountId: accountId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { automation: { select: { name: true } } },
  });
  const items: SmartReplyItem[] = rows.map((r) => ({
    id: r.id,
    automationName: r.automation.name,
    commenterName: r.commenterName,
    commentText: r.commentText,
    category: r.category,
    source: r.source,
    provider: r.provider,
    publicReply: r.publicReply,
    dmOpener: r.dmOpener,
    sendResource: r.sendResource,
    status: r.status,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
  }));
  return NextResponse.json({ success: true, data: { items } });
}
