import { NextRequest, NextResponse } from "next/server";
import { getCurrentWorkspaceId } from "@/lib/auth";
import { prisma } from "@/lib/db/client";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/**
 * Everyone who has written to or been answered by your accounts, as CSV.
 * The igsid column is what Meta Ads Manager takes for an Instagram custom audience.
 */
export async function GET(request: NextRequest) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const tag = request.nextUrl.searchParams.get("tag")?.toLowerCase() || null;
  const contacts = await prisma.contact.findMany({
    where: { instagramAccount: { workspaceId }, ...(tag ? { tags: { has: tag } } : {}) },
    select: {
      igsid: true,
      username: true,
      tags: true,
      fields: true,
      lastInboundAt: true,
      instagramAccount: { select: { username: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const rows = [
    ["account", "igsid", "username", "tags", "fields", "last_message_at"].join(","),
    ...contacts.map((c) =>
      [
        cell(c.instagramAccount.username),
        cell(c.igsid),
        cell(c.username),
        cell(c.tags.join(" ")),
        cell(JSON.stringify(c.fields ?? {})),
        cell(c.lastInboundAt?.toISOString() ?? ""),
      ].join(",")
    ),
  ];
  return new NextResponse(rows.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="contacts${tag ? `-${tag}` : ""}.csv"`,
    },
  });
}
