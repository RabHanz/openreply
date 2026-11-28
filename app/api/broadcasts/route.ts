import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentWorkspaceId } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { getWorkspaceInstagramAccount } from "@/lib/instagram-accounts";
import { sendBroadcast } from "@/lib/broadcast-send";
import { attachmentListSchema } from "@/lib/media";
import { splitAudience } from "@/lib/broadcast";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  instagramAccountId: z.string().min(1),
  message: z.string().trim().min(1).max(1000),
  tag: z.string().trim().max(50).optional().nullable(),
  attachments: attachmentListSchema.optional().default([]),
  scheduledAt: z.string().datetime({ offset: true }).optional().nullable(),
});

async function contactsOf(instagramAccountId: string) {
  return prisma.contact.findMany({
    where: { instagramAccountId },
    select: { igsid: true, lastInboundAt: true, automationPaused: true, tags: true },
  });
}

/** Past broadcasts, the tags in use, and how many people each would reach now. */
export async function GET(request: NextRequest) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const account = await getWorkspaceInstagramAccount(
    workspaceId,
    request.nextUrl.searchParams.get("instagramAccountId")
  );
  if (!account) return NextResponse.json({ success: true, data: { broadcasts: [], tags: [], reachable: 0 } });
  const contacts = await contactsOf(account.id);
  const tags = [...new Set(contacts.flatMap((c) => c.tags))].sort();
  const broadcasts = await prisma.broadcast.findMany({
    where: { workspaceId, instagramAccountId: account.id },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return NextResponse.json({
    success: true,
    data: {
      broadcasts,
      tags: tags.map((t) => ({ tag: t, reachable: splitAudience(contacts, t).send.length })),
      reachable: splitAudience(contacts, null).send.length,
      total: contacts.length,
    },
  });
}

/** Send now, or at scheduledAt, to everyone in the window then (optionally with one tag). */
export async function POST(request: NextRequest) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const owned = await getWorkspaceInstagramAccount(workspaceId, parsed.data.instagramAccountId);
  if (!owned) return NextResponse.json({ success: false, error: "Account not found" }, { status: 404 });
  const scheduledAt = parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : null;
  if (scheduledAt && scheduledAt.getTime() < Date.now() - 60_000) {
    return NextResponse.json({ success: false, error: "Pick a time in the future" }, { status: 400 });
  }
  const broadcast = await prisma.broadcast.create({
    data: {
      workspaceId,
      instagramAccountId: owned.id,
      message: parsed.data.message,
      attachments: parsed.data.attachments,
      tag: parsed.data.tag?.toLowerCase() || null,
      scheduledAt,
      status: "scheduled",
    },
  });
  if (scheduledAt && scheduledAt.getTime() > Date.now()) {
    return NextResponse.json({ success: true, data: broadcast }, { status: 201 });
  }
  const result = await sendBroadcast(broadcast.id);
  return NextResponse.json(
    { success: true, data: { ...broadcast, status: "sent", sentCount: result?.sent ?? 0, failedCount: result?.failed ?? 0, skippedCount: result?.skipped ?? 0 } },
    { status: 201 }
  );
}
