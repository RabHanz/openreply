import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db/client";
import {
  attachmentKind,
  buildMediaUrl,
  rejectReason,
  safeFileName,
  type Attachment,
} from "@/lib/media";

/** Keep an uploaded file and return the attachment that points at it. */
export async function storeMedia(
  workspaceId: string,
  name: string,
  bytes: Buffer
): Promise<{ ok: true; attachment: Attachment } | { ok: false; error: string }> {
  const reason = rejectReason(name, bytes.length);
  const kind = attachmentKind(name);
  if (reason || !kind) return { ok: false, error: reason ?? "Unsupported file" };
  const token = randomBytes(24).toString("base64url");
  const fileName = safeFileName(name);
  await prisma.mediaFile.create({
    data: { workspaceId, token, name: fileName, mimeType: kind.mime, size: bytes.length, data: new Uint8Array(bytes) },
  });
  return { ok: true, attachment: { type: kind.type, url: buildMediaUrl(token, fileName), name: fileName } };
}
