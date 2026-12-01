import { json, raw, type CapabilityContext, type Input } from "@/lib/capabilities/core";
import { prisma } from "@/lib/db/client";
import { toCsv } from "@/lib/leads";


// The emails and phone numbers people left in DMs. ?format=csv downloads them.
export async function GET(ctx: CapabilityContext, input: Input) {
  const workspaceId = ctx.workspaceId;
  const accountId = (input["instagramAccountId"] ?? null);
  const leads = await prisma.lead.findMany({
    where: {
      workspaceId,
      ...(accountId && accountId !== "all" ? { instagramAccountId: accountId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 10_000,
    include: { instagramAccount: { select: { username: true } } },
  });
  const automationIds = [...new Set(leads.map((l) => l.automationId).filter(Boolean))] as string[];
  const names = new Map(
    (
      await prisma.automation.findMany({
        where: { id: { in: automationIds }, workspaceId },
        select: { id: true, name: true },
      })
    ).map((a) => [a.id, a.name])
  );

  const rows = leads.map((l) => ({
    id: l.id,
    createdAt: l.createdAt.toISOString(),
    account: l.instagramAccount.username,
    username: l.username,
    kind: l.kind,
    value: l.value,
    campaign: (l.automationId && names.get(l.automationId)) || null,
    emailSent: Boolean(l.emailSentAt),
  }));

  if ((input["format"] ?? null) === "csv") {
    const csv = toCsv([
      ["date", "account", "instagram user", "type", "email or phone", "campaign", "link emailed"],
      ...rows.map((r) => [
        r.createdAt,
        `@${r.account}`,
        r.username ? `@${r.username}` : "",
        r.kind,
        r.value,
        r.campaign ?? "",
        r.emailSent ? "yes" : "no",
      ]),
    ]);
    return raw(csv, "text/csv; charset=utf-8", `leads-${new Date().toISOString().slice(0, 10)}.csv`);
  }
  return json({ success: true, data: { leads: rows } });
}
