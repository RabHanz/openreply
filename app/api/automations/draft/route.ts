import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentWorkspaceId } from "@/lib/auth";
import { draftCampaign } from "@/lib/campaign-draft";
import { SmartModelUnavailable } from "@/lib/smart/llm";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({ description: z.string().trim().min(10).max(2000) });

/** Draft a campaign from a description. Saves nothing; the editor shows it for review. */
export async function POST(request: NextRequest) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: "Describe the campaign in a sentence or two" }, { status: 400 });
  }
  try {
    const draft = await draftCampaign(parsed.data.description);
    if (!draft) return NextResponse.json({ success: false, error: "The draft didn't come out right. Try again" }, { status: 502 });
    return NextResponse.json({ success: true, data: draft });
  } catch (error) {
    const message =
      error instanceof SmartModelUnavailable ? "The writing model isn't set up on this instance" : "The draft didn't come out right. Try again";
    return NextResponse.json({ success: false, error: message }, { status: 502 });
  }
}
