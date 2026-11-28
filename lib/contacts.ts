import { prisma } from "@/lib/db/client";

// Per-person automation state. igUserId is the connected account's Instagram
// id (webhook entry.id); igsid is the other person's Instagram-scoped id.

/** True when the owner has paused automations for this person. */
export async function isAutomationPaused(
  igUserId: string,
  igsid: string
): Promise<boolean> {
  const contact = await prisma.contact.findFirst({
    where: { igsid, instagramAccount: { instagramId: igUserId } },
    select: { automationPaused: true },
  });
  return contact?.automationPaused ?? false;
}

/**
 * Record that this person just wrote, tapped or mentioned the account.
 * Returns firstContact when we had never heard from them before.
 */
export async function recordInbound(
  igUserId: string,
  igsid: string,
  at: Date = new Date()
): Promise<{ firstContact: boolean }> {
  const account = await prisma.instagramAccount.findUnique({
    where: { instagramId: igUserId },
    select: { id: true },
  });
  if (!account) return { firstContact: false };
  const where = {
    instagramAccountId_igsid: { instagramAccountId: account.id, igsid },
  };
  const existing = await prisma.contact.findUnique({
    where,
    select: { lastInboundAt: true },
  });
  await prisma.contact.upsert({
    where,
    create: { instagramAccountId: account.id, igsid, lastInboundAt: at },
    update: { lastInboundAt: at },
  });
  return { firstContact: !existing?.lastInboundAt };
}

/** When this person last wrote to the account, or null if never. */
export async function getLastInbound(
  igUserId: string,
  igsid: string
): Promise<Date | null> {
  const contact = await prisma.contact.findFirst({
    where: { igsid, instagramAccount: { instagramId: igUserId } },
    select: { lastInboundAt: true },
  });
  return contact?.lastInboundAt ?? null;
}

export interface AwaitingLead {
  automationId: string;
  attempts: number;
  since: Date;
}

/** The campaign this person still owes an email or phone to, if any. */
export async function getAwaitingLead(
  igUserId: string,
  igsid: string
): Promise<AwaitingLead | null> {
  const c = await prisma.contact.findFirst({
    where: { igsid, instagramAccount: { instagramId: igUserId } },
    select: {
      awaitingLeadAutomationId: true,
      awaitingLeadAttempts: true,
      awaitingLeadSince: true,
    },
  });
  if (!c?.awaitingLeadAutomationId || !c.awaitingLeadSince) return null;
  return {
    automationId: c.awaitingLeadAutomationId,
    attempts: c.awaitingLeadAttempts,
    since: c.awaitingLeadSince,
  };
}

/** Start, update (attempts) or clear (null) waiting for a lead answer. */
export async function setAwaitingLead(
  instagramAccountRowId: string,
  igsid: string,
  automationId: string | null,
  attempts = 0
): Promise<void> {
  const data = {
    awaitingLeadAutomationId: automationId,
    awaitingLeadAttempts: automationId ? attempts : 0,
    awaitingLeadSince: automationId ? new Date() : null,
  };
  await prisma.contact.upsert({
    where: {
      instagramAccountId_igsid: { instagramAccountId: instagramAccountRowId, igsid },
    },
    create: { instagramAccountId: instagramAccountRowId, igsid, ...data },
    update: data,
  });
}

/** Pause or resume automations for one person on one account (by row id). */
export async function setAutomationPaused(
  instagramAccountRowId: string,
  igsid: string,
  paused: boolean,
  username?: string | null
) {
  return prisma.contact.upsert({
    where: {
      instagramAccountId_igsid: {
        instagramAccountId: instagramAccountRowId,
        igsid,
      },
    },
    create: {
      instagramAccountId: instagramAccountRowId,
      igsid,
      username: username ?? null,
      automationPaused: paused,
      pausedAt: paused ? new Date() : null,
    },
    update: {
      automationPaused: paused,
      pausedAt: paused ? new Date() : null,
      ...(username ? { username } : {}),
    },
    select: { automationPaused: true, pausedAt: true },
  });
}
