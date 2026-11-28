import { NextRequest, NextResponse } from "next/server";
import { getCurrentWorkspaceId } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { getWorkspaceInstagramAccount } from "@/lib/instagram-accounts";
import { MetaApiError, subscribeInstagramAccountToWebhooks } from "@/lib/meta/client";
import { decryptToken } from "@/lib/meta/oauth";

type RouteProps = { params: Promise<{ id: string }> };

// Ask Instagram again for every event this app uses (comments, DMs, taps,
// story mentions...). Safe to press any time.
export async function POST(_request: NextRequest, { params }: RouteProps) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const account = await getWorkspaceInstagramAccount(workspaceId, id);
  if (!account || account.id !== id) {
    return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
  }
  try {
    const result = await subscribeInstagramAccountToWebhooks(
      account.instagramId,
      decryptToken(account.accessToken)
    );
    await prisma.instagramAccount.update({
      where: { id },
      data: { webhookSubscribed: true },
    });
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof MetaApiError ? error.message : "Instagram did not answer.",
      },
      { status: 502 }
    );
  }
}
