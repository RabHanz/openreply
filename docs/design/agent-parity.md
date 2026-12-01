# Agent parity: one capability layer, three adapters

Director, 1 Dec 2026: "slipnote needs complete api/mcp parity so any external agent can use all of its capabilities and make it ai native."

## The shape

Everything a person can do in Slipnote is a **capability** in `lib/capabilities/`: a name, a zod input, a scope (`read`, `write` or `send`), MCP annotations, and a handler. Nothing else holds product logic.

- **App routes** (`app/api/**/route.ts`) are one line each: `export const POST = sessionRoute("automations.create")`. The UI keeps calling the URLs it always did.
- **REST** `/api/v1/*` (`app/api/v1/[...path]`), described by the generated OpenAPI 3.1 at `/api/v1/openapi.json`.
- **MCP** at `/mcp`, Streamable HTTP with stateless JSON replies. Tools, schemas and annotations come from the same registry.
- **CLI** `cli/` (`npx slipnote`): `login`, `init` (adds the server to Claude Code, Cursor and Codex), `tools`, every tool as a subcommand, and `mcp` (a stdio bridge to `/mcp`).

All four call `runCapability()` (`lib/capabilities/run.ts`), the only place these rules live:

| Rule | How |
|---|---|
| Auth | Session for people. For agents, a workspace API key (`sk_slip_…`, SHA-256 at rest, shown once, revocable in Settings → Agents) or an OAuth 2.1 token (PKCE S256, dynamic client registration, `/.well-known/oauth-*`). Either acts with its creator's current role. |
| Scopes | `read`, `write`, `send`. Without the scope: `insufficient_scope`. Members who are not admins can grant only `read` through OAuth. |
| Reason | Every agent write needs a `reason`, stored in `AgentAction` and shown beside the row: "Added by Claude through Claude Code: …". |
| Holds | Capabilities marked `hold` (delete a campaign, send a broadcast, disconnect an account, invite or remove a member, delete a webhook) return a `HeldAction` with an exact preview to agents. `confirm_hold` runs it (scope-checked again for the held capability), `cancel_hold` drops it, 24 h expiry. People in the app are not held; the app asks them itself. |
| Dry run | `dry_run` on any write validates and previews without running. |
| Idempotency | `send` capabilities require an `idempotency_key` from agents. One `IdempotencyRecord` per key; a retry replays the stored reply; a refusal frees the key. |
| Instagram limits | `send_dm` checks the 24-hour window (`window_closed`) and takes a slot from the worker's hourly Meta counter (`rate_limited` with `retry_after`). Agent keys are also capped at 120 calls a minute. |
| Undo | Deleting a campaign sets `deletedAt` and pauses it; `restore_automation` brings it back for 30 days; the housekeeping cron purges after. |
| Plans | `lib/entitlements.ts` applies inside handlers and through a capability's `feature`, so API, MCP and UI are gated the same way; self-hosted has everything. |
| Errors | `CapabilityError`: `{ success: false, error, code, next_step }` from a fixed code list. |

Events go out as signed webhooks (`lib/webhooks.ts`): `comment.matched` (worker), `dm.sent` and `dm.failed` (one Prisma query hook on DmLog writes, so a retried send that fails again fires again), `lead.captured` (worker), `link.opened` (`/r/[slug]`). Header `Slipnote-Signature: t=<unix>,v1=<HMAC-SHA256 of "<t>.<body>">`. Each delivery is a row, tried at once, retried with backoff (1 m, 5 m, 30 m, 2 h, 8 h) by `/api/cron/agent-housekeeping`, and readable as a log. Receivers dedupe on `Slipnote-Delivery`.

`__tests__/agent-parity.test.ts` fails when a route handler bypasses the layer, a UI `fetch("/api/…")` hits a route outside it, a capability lacks its MCP tool or REST route, or a destructive capability is neither held nor human-only.

## Capability inventory

Generated from the running server's OpenAPI and the app's route files.

| Area | MCP tool / CLI | REST | Scope | Safety | App route (UI) |
|---|---|---|---|---|---|
| Accounts | `disconnect_account` | `POST /api/v1/accounts/disconnect` | write | held, destructive | POST /api/instagram/disconnect |
| Accounts | `get_account` | `GET /api/v1/accounts/{id}` | read | - | GET /api/instagram/accounts/[id] |
| Accounts | `get_connect_link` | `GET /api/v1/accounts/connect-link` | read | - | (agent read only; no screen calls it yet) |
| Accounts | `get_profile` | `GET /api/v1/accounts/profile` | read | - | GET /api/instagram/profile |
| Accounts | `list_accounts` | `GET /api/v1/accounts` | read | - | GET /api/instagram/accounts |
| Accounts | `list_posts` | `GET /api/v1/posts` | read | - | GET /api/instagram/posts |
| Accounts | `resubscribe_account` | `POST /api/v1/accounts/{id}/resubscribe` | write | - | POST /api/instagram/accounts/[id]/resubscribe |
| Accounts | `update_account` | `PATCH /api/v1/accounts/{id}` | write | - | PATCH /api/instagram/accounts/[id] |
| Activity | `get_diagnostics` | `GET /api/v1/diagnostics` | read | - | GET /api/admin/diagnostics |
| Activity | `list_logs` | `GET /api/v1/logs` | read | - | GET /api/logs |
| Agents | `cancel_hold` | `POST /api/v1/holds/{hold_id}/cancel` | write | - | POST /api/agents/holds/[hold_id]/cancel |
| Agents | `confirm_hold` | `POST /api/v1/holds/{hold_id}/confirm` | write | destructive | POST /api/agents/holds/[hold_id]/confirm |
| Agents | `create_webhook` | `POST /api/v1/webhooks` | write | - | POST /api/agents/webhooks |
| Agents | `delete_webhook` | `DELETE /api/v1/webhooks/{id}` | write | held, destructive | DELETE /api/agents/webhooks/[id] |
| Agents | `list_agent_activity` | `GET /api/v1/activity` | read | - | GET /api/agents/activity |
| Agents | `list_holds` | `GET /api/v1/holds` | read | - | GET /api/agents/holds |
| Agents | `list_webhook_deliveries` | `GET /api/v1/webhooks/{id}/deliveries` | read | - | GET /api/agents/webhooks/[id]/deliveries |
| Agents | `list_webhooks` | `GET /api/v1/webhooks` | read | - | GET /api/agents/webhooks |
| Agents | `test_webhook` | `POST /api/v1/webhooks/{id}/test` | write | - | POST /api/agents/webhooks/[id]/test |
| Agents | `update_webhook` | `PATCH /api/v1/webhooks/{id}` | write | - | PATCH /api/agents/webhooks/[id] |
| Broadcasts | `list_broadcasts` | `GET /api/v1/broadcasts` | read | - | GET /api/broadcasts |
| Broadcasts | `send_broadcast` | `POST /api/v1/broadcasts` | send | held, idempotency key | POST /api/broadcasts |
| Campaigns | `create_automation` | `POST /api/v1/automations` | write | - | POST /api/automations |
| Campaigns | `delete_automation` | `DELETE /api/v1/automations/{id}` | write | held, destructive | DELETE /api/automations |
| Campaigns | `draft_automation` | `POST /api/v1/automations/draft` | read | - | POST /api/automations/draft |
| Campaigns | `get_automation` | `GET /api/v1/automations/{id}` | read | - | (agent read only; no screen calls it yet) |
| Campaigns | `import_automations` | `POST /api/v1/automations/import` | write | - | POST /api/automations/import |
| Campaigns | `list_automations` | `GET /api/v1/automations` | read | - | GET /api/automations |
| Campaigns | `list_deleted_automations` | `GET /api/v1/automations/deleted` | read | - | GET /api/automations/deleted |
| Campaigns | `restore_automation` | `POST /api/v1/automations/{id}/restore` | write | - | POST /api/automations/[id]/restore |
| Campaigns | `update_automation` | `PATCH /api/v1/automations/{id}` | write | - | PATCH /api/automations |
| Campaigns | `upload_media` | `POST /api/v1/media` | write | - | POST /api/media |
| Inbox | `get_conversation` | `GET /api/v1/conversations/{id}` | read | - | GET /api/instagram/conversations/[id] |
| Inbox | `list_conversations` | `GET /api/v1/conversations` | read | - | GET /api/instagram/conversations |
| Inbox | `list_smart_replies` | `GET /api/v1/smart-replies` | read | - | GET /api/smart-replies |
| Inbox | `review_smart_reply` | `POST /api/v1/smart-replies/{id}` | send | - | POST /api/smart-replies/[id] |
| Inbox | `send_dm` | `POST /api/v1/conversations/{conversationId}/messages` | send | idempotency key | POST /api/instagram/conversations |
| Inbox | `update_conversation` | `PATCH /api/v1/conversations/{id}` | write | - | PATCH /api/instagram/conversations/[id] |
| Insights | `get_funnel` | `GET /api/v1/funnel` | read | - | (agent read only; no screen calls it yet) |
| Insights | `get_overview` | `GET /api/v1/accounts/overview` | read | - | GET /api/instagram/overview |
| Insights | `get_stats` | `GET /api/v1/stats` | read | - | GET /api/dashboard/stats |
| Insights | `get_summary` | `GET /api/v1/summary` | read | - | (agent read only; no screen calls it yet) |
| Insights | `list_keywords` | `GET /api/v1/keywords` | read | - | (agent read only; no screen calls it yet) |
| People | `export_contacts` | `GET /api/v1/contacts/export` | read | - | GET /api/contacts/export |
| People | `list_contacts` | `GET /api/v1/contacts` | read | - | (agent read only; no screen calls it yet) |
| People | `list_leads` | `GET /api/v1/leads` | read | - | GET /api/leads |
| Team | `get_integrations` | `GET /api/v1/integrations` | read | - | GET /api/workspace/integrations |
| Team | `invite_member` | `POST /api/v1/members` | write | held | POST /api/workspace/members |
| Team | `list_members` | `GET /api/v1/members` | read | - | GET /api/workspace/members |
| Team | `remove_member` | `POST /api/v1/members/remove` | write | held, destructive | DELETE /api/workspace/members |
| Team | `update_integrations` | `PATCH /api/v1/integrations` | write | - | PATCH /api/workspace/integrations |
| Team | `update_member_role` | `PATCH /api/v1/members/{memberId}` | write | - | PATCH /api/workspace/members |

Tools by area: Accounts 8, Activity 2, Agents 10, Broadcasts 2, Campaigns 10, Inbox 6, Insights 5, People 3, Team 6. Total 52.

The six rows with no screen (`get_summary`, `get_funnel`, `list_keywords`, `list_contacts`, `get_automation`, `get_connect_link`) are agent-shaped reads of what the app shows on Today, Keywords and People. `get_summary` and the Today page share `lib/today.ts`.

Human-only (in the registry, refused to agents with `human_only`): `list_api_keys`, `create_api_key`, `revoke_api_key`, so an agent can never mint itself more access.

Outside the layer on purpose (each listed with its reason in the parity test): NextAuth, the health probe, Meta's inbound webhook, the Instagram OAuth redirect and callback (agents get `get_connect_link`), accepting an invitation (the invited person, signed in as themselves), crons, the OAuth endpoints, and the `/api/service/*` service-token routes kept stable for VentureOS.

## Left for later

- Refresh tokens for OAuth clients (tokens last 90 days; the client signs in again).
- The agent rate cap is per process; move it to Redis if hosted runs more than one replica.
- Publishing the `slipnote` package to npm. Until then: `node cli/bin/slipnote.mjs`, and Codex's `npx -y slipnote mcp` line from `init` needs the package published.

## Next: PWA + native

The Director, 1 Dec: "a complete webapp now a pwa and sw and a native app route as the next step". Its own lane; this layer is what makes it cheap.

**Installable PWA.** `app/manifest.ts` exists. Still needed: maskable 192 and 512 icons and an Apple touch icon from the Slipnote marks; `display: standalone` with theme and background colours from the paper and ink tokens; a service worker (hand-written `public/sw.js`, registered from the dashboard layout) that precaches the app shell and fonts, serves the shell offline with a plain offline state, goes network-first for `/api/*` and never caches API replies (nothing stale or private on disk), and cache-first for hashed `/_next/static/*`; Web Push (VAPID keys, a `PushSubscription` table, a capability to subscribe) so a new hold or a failed note reaches the owner's phone as "needs you", with the notification opening Settings → Agents.

**Native route: Capacitor around the same Next app.** The app's screens already run on the capability layer, so a Capacitor shell that loads the hosted app has full parity on day one and stays there with every release, with no second UI to keep in step. Native plugins cover what the web cannot: APNs and FCM push for holds and failures, the share sheet ("share a post to Slipnote" starts a campaign), and biometric unlock. Expo would be a second UI calling `/api/v1` over OAuth. The layer supports that, but every new screen would be built twice; it pays only if Slipnote needs offline-first work or heavy native gestures, and it does not today. Plan for App Store guideline 4.2, which rejects thin web wrappers: ship the native app with push and share from the first build.
