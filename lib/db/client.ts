import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/app/generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

type DmLogRow = {
  id?: string;
  workspaceId?: string;
  automationId?: string;
  instagramAccountId?: string;
  commenterId?: string;
  commenterName?: string | null;
  commentText?: string;
  matchedKeyword?: string | null;
  status?: string;
  errorMessage?: string | null;
};
type DmLogArgs = { data?: { status?: unknown }; create?: { status?: unknown }; update?: { status?: unknown } };

/**
 * dm.sent and dm.failed webhook events, in one place rather than at the dozen
 * sites in the worker that write a log: a row written as SENT or FAILED.
 * Never awaited, never throws. (comment.matched is published by the worker.)
 */
function publishDmEvents(base: PrismaClient, operation: string, args: DmLogArgs, result: unknown) {
  const written = (operation === "upsert" ? args.update?.status ?? args.create?.status : args.data?.status) as string | undefined;
  if (written !== "SENT" && written !== "FAILED") return;
  void (async () => {
    const r = result as DmLogRow | null;
    const row = r?.workspaceId && r.status ? r : r?.id ? ((await base.dmLog.findUnique({ where: { id: r.id } })) as DmLogRow | null) : null;
    if (!row?.workspaceId) return;
    const { publishEvent } = await import("@/lib/webhooks");
    const data = {
      dm_log_id: row.id,
      campaign_id: row.automationId,
      instagram_account_id: row.instagramAccountId,
      commenter_id: row.commenterId,
      commenter_name: row.commenterName ?? null,
      comment_text: row.commentText,
      keyword: row.matchedKeyword ?? null,
      status: row.status,
      error: row.errorMessage ?? null,
    };
    if (row.status === "SENT") await publishEvent(row.workspaceId, "dm.sent", data);
    if (row.status === "FAILED") {
      await publishEvent(row.workspaceId, "dm.failed", data);
      const { notifyWorkspace } = await import("@/lib/notify");
      await notifyWorkspace(
        row.workspaceId,
        "failures",
        {
          title: "A reply did not send",
          body: `${row.commenterName ? `@${row.commenterName}` : "Someone"} commented${row.matchedKeyword ? ` "${row.matchedKeyword}"` : ""} and the DM failed${row.errorMessage ? `: ${row.errorMessage}` : ""}.`,
          url: "/logs",
          tag: "failures",
        },
        "failures"
      );
    }
  })().catch(() => undefined);
}

function createPrismaClient() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL environment variable is required");
  }

  const base = new PrismaClient({
    adapter: new PrismaPg(databaseUrl),
  });
  // A query extension leaves the client's shape unchanged, so it stays a PrismaClient for every caller.
  return base.$extends({
    query: {
      dmLog: {
        async $allOperations({ operation, args, query }) {
          const result = await query(args);
          if (operation === "create" || operation === "update" || operation === "upsert") {
            publishDmEvents(base, operation, args as never, result);
          }
          return result;
        },
      },
    },
  }) as unknown as PrismaClient;
}

export function getPrisma(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = createPrismaClient();
  }

  return globalForPrisma.prisma;
}

export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    return Reflect.get(getPrisma(), prop, receiver);
  },
});
