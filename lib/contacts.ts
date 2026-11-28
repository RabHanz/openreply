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
