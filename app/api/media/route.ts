import { NextRequest, NextResponse } from "next/server";
import { getCurrentWorkspaceId } from "@/lib/auth";
import { storeMedia } from "@/lib/media-store";

export const runtime = "nodejs";

/** Upload one file from the campaign editor; returns the attachment to save. */
export async function POST(request: NextRequest) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ success: false, error: "Choose a file" }, { status: 400 });
  }
  const result = await storeMedia(workspaceId, file.name, Buffer.from(await file.arrayBuffer()));
  if (!result.ok) {
    return NextResponse.json({ success: false, error: result.error }, { status: 400 });
  }
  return NextResponse.json({ success: true, data: result.attachment }, { status: 201 });
}
