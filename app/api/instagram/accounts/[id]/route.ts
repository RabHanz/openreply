import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentWorkspaceId } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { getWorkspaceInstagramAccount } from "@/lib/instagram-accounts";
import {
  deleteIceBreakers,
  getIceBreakers,
  MetaApiError,
  setIceBreakers,
} from "@/lib/meta/client";
import { decryptToken } from "@/lib/meta/oauth";
import { smartModelConfigured } from "@/lib/smart/llm";

export const dynamic = "force-dynamic";

type RouteProps = { params: Promise<{ id: string }> };

const iceBreakerSchema = z.object({
  question: z.string().trim().min(1).max(80),
  answer: z.string().trim().min(1).max(1000),
});

const patchSchema = z.object({
  brandVoice: z.string().max(2000).nullable().optional(),
  smartProvider: z.enum(["gemini", "claude"]).optional(),
  smartDailyLimit: z.number().int().min(0).max(10000).optional(),
  welcomeMessageEnabled: z.boolean().optional(),
  welcomeMessage: z.string().max(1000).nullable().optional(),
  iceBreakers: z.array(iceBreakerSchema).max(4).optional(),
  leadEmailFromName: z.string().max(80).nullable().optional(),
  leadEmailLogoUrl: z.union([z.string().url(), z.literal("")]).nullable().optional(),
  leadEmailColor: z
    .union([z.string().regex(/^#[0-9a-f]{6}$/i), z.literal("")])
    .nullable()
    .optional(),
});

const SELECT = {
  id: true,
  username: true,
  instagramId: true,
  accessToken: true,
  brandVoice: true,
  smartProvider: true,
  smartDailyLimit: true,
  welcomeMessageEnabled: true,
  welcomeMessage: true,
  iceBreakers: true,
  leadEmailFromName: true,
  leadEmailLogoUrl: true,
  leadEmailColor: true,
} as const;

async function readLive(accessToken: string, igUserId: string) {
  try {
    return { live: await getIceBreakers(decryptToken(accessToken), igUserId), liveError: null };
  } catch (error) {
    return {
      live: null,
      liveError: error instanceof MetaApiError ? error.message : "Could not read from Instagram",
    };
  }
}

async function load(workspaceId: string, id: string) {
  const owned = await getWorkspaceInstagramAccount(workspaceId, id);
  if (!owned || owned.id !== id) return null;
  return prisma.instagramAccount.findUnique({ where: { id }, select: SELECT });
}

function view(account: NonNullable<Awaited<ReturnType<typeof load>>>) {
  const { accessToken: _token, ...rest } = account;
  void _token;
  return {
    ...rest,
    smartModelReady: smartModelConfigured(),
    claudeAvailable: Boolean(process.env.ANTHROPIC_API_KEY),
  };
}

// One account's message setup: voice, welcome message, ice breakers, lead email.
export async function GET(_request: NextRequest, { params }: RouteProps) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const account = await load(workspaceId, id);
  if (!account) {
    return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
  }
  const live = await readLive(account.accessToken, account.instagramId);
  return NextResponse.json({ success: true, data: { ...view(account), ...live } });
}

export async function PATCH(request: NextRequest, { params }: RouteProps) {
  const workspaceId = await getCurrentWorkspaceId();
  if (!workspaceId) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const account = await load(workspaceId, id);
  if (!account) {
    return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
  }
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 }
    );
  }
  const { iceBreakers, ...fields } = parsed.data;

  // Instagram first: if it refuses the questions, nothing is saved half-way.
  if (iceBreakers) {
    try {
      const token = decryptToken(account.accessToken);
      if (iceBreakers.length === 0) {
        await deleteIceBreakers(token, account.instagramId);
      } else {
        await setIceBreakers(
          token,
          account.instagramId,
          iceBreakers.map((b, i) => ({ question: b.question, payload: `icebreaker:${i}` }))
        );
      }
    } catch (error) {
      return NextResponse.json(
        {
          success: false,
          error:
            error instanceof MetaApiError
              ? `Instagram did not accept the questions: ${error.message}`
              : "Instagram did not accept the questions.",
        },
        { status: 502 }
      );
    }
  }

  const updated = await prisma.instagramAccount.update({
    where: { id },
    data: {
      ...fields,
      ...(fields.leadEmailLogoUrl === "" ? { leadEmailLogoUrl: null } : {}),
      ...(fields.leadEmailColor === "" ? { leadEmailColor: null } : {}),
      ...(iceBreakers ? { iceBreakers } : {}),
    },
    select: SELECT,
  });
  const live = await readLive(updated.accessToken, updated.instagramId);
  return NextResponse.json({ success: true, data: { ...view(updated), ...live } });
}
