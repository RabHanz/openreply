"use client";

/**
 * The campaign settings that go beyond comment-to-DM: Smart replies, story
 * triggers, quick-reply buttons, more follow-up steps and lead capture. Kept
 * apart from the main builder so each piece stays small and readable.
 */

import { Section, Toggle } from "@/components/form-bits";

export interface CampaignExtras {
  storyReplyTriggerEnabled: boolean;
  storyMentionTriggerEnabled: boolean;
  smartRepliesEnabled: boolean;
  smartResourceDescription: string;
  smartApprovalFirstN: number;
}

export const DEFAULT_EXTRAS: CampaignExtras = {
  storyReplyTriggerEnabled: false,
  storyMentionTriggerEnabled: false,
  smartRepliesEnabled: false,
  smartResourceDescription: "",
  smartApprovalFirstN: 10,
};

export function extrasFromCampaign(c: Record<string, unknown>): CampaignExtras {
  return {
    storyReplyTriggerEnabled: Boolean(c.storyReplyTriggerEnabled),
    storyMentionTriggerEnabled: Boolean(c.storyMentionTriggerEnabled),
    smartRepliesEnabled: Boolean(c.smartRepliesEnabled),
    smartResourceDescription: (c.smartResourceDescription as string | null) ?? "",
    smartApprovalFirstN:
      typeof c.smartApprovalFirstN === "number" ? c.smartApprovalFirstN : 10,
  };
}

const inputClass =
  "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none";

function Row({
  label,
  on,
  onToggle,
}: {
  label: string;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
      <span className="text-sm text-foreground">{label}</span>
      <Toggle on={on} onToggle={onToggle} />
    </div>
  );
}

export default function CampaignExtrasPanel({
  value,
  onChange,
}: {
  value: CampaignExtras;
  onChange: (next: CampaignExtras) => void;
}) {
  const set = (patch: Partial<CampaignExtras>) => onChange({ ...value, ...patch });

  return (
    <>
      <Section title="Stories">
        <Row
          label="also reply when someone answers your story with these words"
          on={value.storyReplyTriggerEnabled}
          onToggle={() =>
            set({ storyReplyTriggerEnabled: !value.storyReplyTriggerEnabled })
          }
        />
        <Row
          label="also reply when someone mentions you in their story"
          on={value.storyMentionTriggerEnabled}
          onToggle={() =>
            set({ storyMentionTriggerEnabled: !value.storyMentionTriggerEnabled })
          }
        />
        {value.storyMentionTriggerEnabled && (
          <p className="text-xs text-muted">
            Every story mention gets your DM, whatever their story says.
          </p>
        )}
      </Section>

      <Section title="Smart replies">
        <Row
          label="read each comment and answer like a person"
          on={value.smartRepliesEnabled}
          onToggle={() => set({ smartRepliesEnabled: !value.smartRepliesEnabled })}
        />
        {value.smartRepliesEnabled && (
          <div className="space-y-2">
            <p className="text-xs text-muted">
              Typos like &quot;lnik&quot; still count. Sentences and questions get a
              short reply in your voice. Spam and rude comments are ignored. The
              word on its own still gets your normal messages.
            </p>
            <label className="block text-xs text-muted">
              What you send them, in a few words
              <input
                value={value.smartResourceDescription}
                onChange={(e) => set({ smartResourceDescription: e.target.value })}
                placeholder="A free 5-day plan for a calmer week"
                maxLength={500}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="flex flex-wrap items-center gap-2 text-xs text-muted">
              Let me approve the first
              <input
                type="number"
                min={0}
                max={1000}
                value={value.smartApprovalFirstN}
                onChange={(e) =>
                  set({
                    smartApprovalFirstN: Math.max(
                      0,
                      Math.min(1000, Math.floor(Number(e.target.value) || 0))
                    ),
                  })
                }
                className="w-20 rounded-lg border border-border bg-surface px-2 py-1 text-sm text-foreground focus:border-accent/40 focus:outline-none"
              />
              replies in the inbox before they go out (0 sends them straight away)
            </label>
          </div>
        )}
      </Section>
    </>
  );
}
