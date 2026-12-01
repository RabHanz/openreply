import { workspaceHas } from "@/lib/entitlements";

/**
 * Tell the owner's own systems what happened (Zapier, Make, n8n, a Google
 * Sheets Apps Script): one JSON POST per event to the account's webhook URL.
 * Best effort with a short timeout; a slow or broken endpoint never holds up a DM.
 */
export type OutgoingEvent = {
  event: "dm_sent" | "lead_captured" | "dm_feedback" | "dm_escalation";
  account: string;
  campaignId: string;
  campaignName: string;
  contactId: string;
  username?: string | null;
  data?: Record<string, unknown>;
};

export async function emitEvent(
  url: string | null | undefined,
  event: OutgoingEvent,
  workspaceId: string
): Promise<void> {
  if (!url || !(await workspaceHas(workspaceId, "integrations"))) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Slipnote-Webhook/1" },
      body: JSON.stringify({ ...event, at: new Date().toISOString() }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    console.log(`[webhook] ${event.event} not delivered:`, error instanceof Error ? error.message : error);
  }
}
