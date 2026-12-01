import { NextRequest, NextResponse } from "next/server";
import { authorizationServerMetadata, protectedResourceMetadata } from "@/lib/capabilities/oauth";

export const dynamic = "force-dynamic";

/** /.well-known/* (rewritten here in next.config.ts): the metadata MCP clients read before signing in. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const [name] = (await params).path;
  const body =
    name === "oauth-protected-resource"
      ? protectedResourceMetadata()
      : name === "oauth-authorization-server" || name === "openid-configuration"
        ? authorizationServerMetadata()
        : null;
  if (!body) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(body, { headers: { "Access-Control-Allow-Origin": "*" } });
}
