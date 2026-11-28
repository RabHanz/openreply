import { NextRequest, NextResponse } from "next/server";
import { getCurrentWorkspaceId } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { toCsv } from "@/lib/leads";

export const dynamic = "force-dynamic";

// The emails and phone numbers people left in DMs. ?format=csv downloads them.
export async function GET(request: NextRequest) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const accountId = request.nextUrl.searchParams.get("instagramAccountId");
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

  if (request.nextUrl.searchParams.get("format") === "csv") {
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
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }
  return NextResponse.json({ success: true, data: { leads: rows } });
}
