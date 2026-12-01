import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { needsYou, weekSentence, type TodayInput } from "@/lib/today";
import { READ, defineCapability, json, q } from "../core";
import * as stats from "../handlers/dashboard-stats";

const DAY = 86_400_000;

/** Per-keyword funnel: comments → notes sent → link opens → emails. Opens and emails are counted per campaign. */
export async function funnel(workspaceId: string, days: number, instagramAccountId?: string) {
  const since = new Date(Date.now() - days * DAY);
  const scope = { workspaceId, createdAt: { gte: since }, ...(instagramAccountId ? { instagramAccountId } : {}) };
  const [logs, clicks, leads, campaigns] = await Promise.all([
    prisma.dmLog.groupBy({ by: ["automationId", "matchedKeyword", "status"], where: scope, _count: { _all: true } }),
    prisma.linkClick.groupBy({ by: ["automationId"], where: scope, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ["automationId", "kind"], where: scope, _count: { _all: true } }),
    prisma.automation.findMany({
      where: { workspaceId, ...(instagramAccountId ? { instagramAccountId } : {}) },
      select: { id: true, name: true, keywords: true, isActive: true, deletedAt: true },
    }),
  ]);
  const byCampaign = new Map(
    campaigns.map((c) => [
      c.id,
      { campaign_id: c.id, name: c.name, keywords: c.keywords, active: c.isActive && !c.deletedAt, comments: 0, notes_sent: 0, link_opens: 0, emails: 0 },
    ])
  );
  const byKeyword = new Map<string, { keyword: string; campaign_ids: Set<string>; comments: number; notes_sent: number; failed: number }>();
  for (const row of logs) {
    const n = row._count._all;
    const c = byCampaign.get(row.automationId);
    if (c) {
      c.comments += n;
      if (row.status === "SENT") c.notes_sent += n;
    }
    const word = (row.matchedKeyword ?? "(any comment)").toLowerCase();
    const k = byKeyword.get(word) ?? { keyword: word, campaign_ids: new Set(), comments: 0, notes_sent: 0, failed: 0 };
    k.campaign_ids.add(row.automationId);
    k.comments += n;
    if (row.status === "SENT") k.notes_sent += n;
    if (row.status === "FAILED") k.failed += n;
    byKeyword.set(word, k);
  }
  for (const row of clicks) {
    const c = byCampaign.get(row.automationId);
    if (c) c.link_opens += row._count._all;
  }
  for (const row of leads) {
    const c = row.automationId ? byCampaign.get(row.automationId) : null;
    if (c && row.kind === "email") c.emails += row._count._all;
  }
  const rate = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
  const keywords = [...byKeyword.values()]
    .map((k) => {
      const camps = [...k.campaign_ids].map((id) => byCampaign.get(id)).filter((c) => c !== undefined);
      const link_opens = camps.reduce((t, c) => t + c.link_opens, 0);
      const emails = camps.reduce((t, c) => t + c.emails, 0);
      return {
        keyword: k.keyword,
        comments: k.comments,
        notes_sent: k.notes_sent,
        failed: k.failed,
        link_opens,
        emails,
        opens_and_emails_counted_per: "campaign" as const,
        campaigns: camps.map((c) => c.name),
        sent_rate_pct: rate(k.notes_sent, k.comments),
        open_rate_pct: rate(link_opens, k.notes_sent),
        email_rate_pct: rate(emails, k.notes_sent),
      };
    })
    .sort((a, b) => b.comments - a.comments);
  return {
    days,
    since: since.toISOString(),
    keywords,
    campaigns: [...byCampaign.values()].filter((c) => c.comments > 0 || c.active).sort((a, b) => b.comments - a.comments),
  };
}

export const insightCapabilities = [
  defineCapability({
    name: "stats.get",
    tool: "get_stats",
    area: "Insights",
    title: "Dashboard numbers",
    description: "The numbers behind the Today page: week totals, 14 days of sends, top keywords, recent activity, account health.",
    scope: "read",
    rest: { method: "GET", path: "/stats" },
    input: z.object({ instagramAccountId: q().describe("An account id, or 'all'") }),
    annotations: READ,
    handler: stats.GET,
  }),
  defineCapability({
    name: "summary.today",
    tool: "get_summary",
    area: "Insights",
    title: "What happened",
    description:
      "The Today page as data: one sentence for the week, the week's funnel numbers, and the list of things that need the owner (including agent proposals waiting on a confirm).",
    scope: "read",
    rest: { method: "GET", path: "/summary" },
    input: z.object({ instagramAccountId: q() }),
    annotations: READ,
    handler: async (ctx, input) => {
      const result = await stats.GET(ctx, input);
      if (result.kind !== "json" || result.status !== 200) return result;
      const data = (result.body as { data: TodayInput }).data;
      const holds = await prisma.heldAction.count({
        where: { workspaceId: ctx.workspaceId, status: "pending", expiresAt: { gt: new Date() } },
      });
      const needs = needsYou(data);
      if (holds > 0) {
        needs.unshift({
          figure: String(holds),
          text: `${holds === 1 ? "agent proposal waits" : "agent proposals wait"} for a confirm.`,
          action: "Review",
          href: "/settings/agents",
        });
      }
      return json({
        success: true,
        data: { sentence: weekSentence(data), week: data.week, needs_you: needs, active_campaigns: data.activeAutomations },
      });
    },
  }),
  defineCapability({
    name: "keywords.list",
    tool: "list_keywords",
    area: "Insights",
    title: "List keywords",
    description: "Every keyword that is listening, which campaign owns it, whether it is on, and its comments and notes in the last 30 days.",
    scope: "read",
    rest: { method: "GET", path: "/keywords" },
    input: z.object({ instagramAccountId: q() }),
    annotations: READ,
    handler: async (ctx, input) => {
      const [campaigns, f] = await Promise.all([
        prisma.automation.findMany({
          where: { workspaceId: ctx.workspaceId, deletedAt: null, ...(input.instagramAccountId ? { instagramAccountId: input.instagramAccountId } : {}) },
          select: { id: true, name: true, keywords: true, isActive: true, matchAnyPost: true, postUrl: true },
        }),
        funnel(ctx.workspaceId, 30, input.instagramAccountId),
      ]);
      const counts = new Map(f.keywords.map((k) => [k.keyword, k]));
      const rows = campaigns.flatMap((c) =>
        c.keywords.map((word) => ({
          keyword: word,
          campaign_id: c.id,
          campaign: c.name,
          active: c.isActive,
          post: c.matchAnyPost ? "any post" : c.postUrl,
          comments_30d: counts.get(word.toLowerCase())?.comments ?? 0,
          notes_sent_30d: counts.get(word.toLowerCase())?.notes_sent ?? 0,
        }))
      );
      return json({ success: true, data: rows });
    },
  }),
  defineCapability({
    name: "funnel.get",
    tool: "get_funnel",
    area: "Insights",
    title: "Keyword funnel",
    description:
      "Per keyword and per campaign: comments → notes sent → link opens → emails, with rates. Link opens and emails are tracked per campaign, so keywords sharing a campaign share those two numbers.",
    scope: "read",
    rest: { method: "GET", path: "/funnel" },
    input: z.object({ days: z.coerce.number().int().min(1).max(365).default(30), instagramAccountId: q() }),
    annotations: READ,
    handler: async (ctx, input) => json({ success: true, data: await funnel(ctx.workspaceId, input.days, input.instagramAccountId) }),
  }),
];
