/**
 * POST /api/service/purchase: a person from an Instagram conversation bought.
 * Sends a Purchase event to the account's Conversions API dataset and tags the
 * contact "customer". Called with the service token by whatever system takes
 * the payment (a Stripe webhook handler, a shop).
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { serviceAuthLogLine, verifyServiceToken } from "@/lib/service-auth";
import { decryptToken } from "@/lib/meta/oauth";
import { sendCapiEvent } from "@/lib/integrations";
import { tagContact } from "@/lib/contacts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    workspace_id: z.string().min(1).max(64),
    instagram_account_id: z.string().min(1).max(128),
    igsid: z.string().min(1).max(64),
    value: z.number().nonnegative(),
    currency: z.string().length(3),
  })
  .strict();

export async function POST(request: NextRequest) {
  const auth = verifyServiceToken(request.headers.get("authorization"));
  if (!auth.ok) {
    const line = serviceAuthLogLine(auth.reason);
    if (line) console.error(line);
    return NextResponse.json({ success: false, error: "unauthorized" }, { status: 401 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: "invalid_body", detail: parsed.error.flatten() }, { status: 400 });
  }
  const body = parsed.data;
  const account = await prisma.instagramAccount.findFirst({
    where: { workspaceId: body.workspace_id, OR: [{ instagramId: body.instagram_account_id }, { id: body.instagram_account_id }] },
    select: { id: true, instagramId: true, capiDatasetId: true, capiAccessToken: true },
  });
  if (!account) return NextResponse.json({ success: false, error: "instagram_account_not_connected" }, { status: 400 });

  await tagContact(account.id, body.igsid, ["customer"]);
  if (!account.capiDatasetId || !account.capiAccessToken) {
    return NextResponse.json({ success: true, data: { conversionsApi: "not_configured" } });
  }
  try {
    await sendCapiEvent(account.capiDatasetId, decryptToken(account.capiAccessToken), {
      name: "Purchase",
      instagramUserId: account.instagramId,
      igsid: body.igsid,
      value: body.value,
      currency: body.currency.toUpperCase(),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: "conversions_api_failed", detail: error instanceof Error ? error.message : String(error) },
      { status: 502 }
    );
  }
  return NextResponse.json({ success: true, data: { conversionsApi: "sent" } });
}
