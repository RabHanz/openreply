import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentWorkspaceId } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { getWorkspaceInstagramAccount } from "@/lib/instagram-accounts";
import { sendAttachment, sendDirectMessage } from "@/lib/meta/client";
import { decryptToken } from "@/lib/meta/oauth";
import { attachmentListSchema } from "@/lib/media";
import { splitAudience } from "@/lib/broadcast";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  instagramAccountId: z.string().min(1),
  message: z.string().trim().min(1).max(1000),
  tag: z.string().trim().max(50).optional().nullable(),
  attachments: attachmentListSchema.optional().default([]),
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

/** Send now to everyone in the window (optionally with one tag). */
export async function POST(request: NextRequest) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const owned = await getWorkspaceInstagramAccount(workspaceId, parsed.data.instagramAccountId);
  if (!owned) return NextResponse.json({ success: false, error: "Account not found" }, { status: 404 });
  const account = await prisma.instagramAccount.findUnique({
    where: { id: owned.id },
    select: { id: true, instagramId: true, accessToken: true },
  });
  if (!account) return NextResponse.json({ success: false, error: "Account not found" }, { status: 404 });

  const tag = parsed.data.tag?.toLowerCase() || null;
  const { send, skipped } = splitAudience(await contactsOf(account.id), tag);
  const token = decryptToken(account.accessToken);
  let sentCount = 0;
  let failedCount = 0;
  // shortcut: sends inline, capped at BROADCAST_MAX people; move to the queue if audiences grow past that.
  for (const contact of send) {
    try {
      await sendDirectMessage(token, account.instagramId, contact.igsid, parsed.data.message);
      for (const file of parsed.data.attachments) {
        await sendAttachment(token, account.instagramId, contact.igsid, file).catch(() => undefined);
      }
      sentCount += 1;
    } catch {
      failedCount += 1;
    }
  }
  const broadcast = await prisma.broadcast.create({
    data: {
      workspaceId,
      instagramAccountId: account.id,
      message: parsed.data.message,
      attachments: parsed.data.attachments,
      tag,
      sentCount,
      failedCount,
      skippedCount: skipped,
    },
  });
  return NextResponse.json({ success: true, data: broadcast }, { status: 201 });
}
