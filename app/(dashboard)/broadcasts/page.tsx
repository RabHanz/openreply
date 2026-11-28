"use client";

/**
 * Broadcasts: one message to everyone who wrote to you in the last 24 hours,
 * or only to people with a tag. Instagram allows nothing automated after that.
 */

import { useCallback, useEffect, useState } from "react";
import AccountSelect, { type AccountOption } from "@/components/account-select";
import AttachmentPicker from "@/components/attachment-picker";
import type { Attachment } from "@/lib/media";

interface BroadcastRow {
  id: string;
  status: string;
  scheduledAt: string | null;
  createdAt: string;
  message: string;
  tag: string | null;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
}
interface Audience {
  broadcasts: BroadcastRow[];
  tags: { tag: string; reachable: number }[];
  reachable: number;
  total: number;
}

const input =
  "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none";

export default function BroadcastsPage() {
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [accountId, setAccountId] = useState("");
  const [data, setData] = useState<Audience | null>(null);
  const [message, setMessage] = useState("");
  const [tag, setTag] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [when, setWhen] = useState("");

  useEffect(() => {
    fetch("/api/instagram/accounts")
      .then((r) => r.json())
      .then((p) => {
        const list: AccountOption[] = p.success ? p.data.instagramAccounts ?? [] : [];
        setAccounts(list);
        if (list[0]) setAccountId(list[0].id);
      })
      .catch(() => setAccounts([]));
  }, []);

  const load = useCallback(() => {
    if (!accountId) return;
    fetch(`/api/broadcasts?instagramAccountId=${accountId}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((p) => setData(p.success ? p.data : null))
      .catch(() => setData(null));
  }, [accountId]);
  useEffect(load, [load]);

  const reach = tag ? data?.tags.find((t) => t.tag === tag)?.reachable ?? 0 : data?.reachable ?? 0;

  async function send() {
    if (!message.trim() || (reach === 0 && !when)) return;
    const ask = when
      ? `Schedule this for ${new Date(when).toLocaleString()}? It goes to whoever is still inside the 24-hour window then.`
      : `Send this to ${reach} ${reach === 1 ? "person" : "people"} now?`;
    if (!window.confirm(ask)) return;
    setBusy(true);
    setNote(null);
    const res = await fetch("/api/broadcasts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        instagramAccountId: accountId,
        message,
        tag: tag || null,
        attachments,
        scheduledAt: when ? new Date(when).toISOString() : null,
      }),
    });
    const p = await res.json().catch(() => null);
    setBusy(false);
    if (!p?.success) return setNote(p?.error ?? "Not sent");
    setNote(
      p.data.status === "scheduled"
        ? `Scheduled for ${new Date(p.data.scheduledAt).toLocaleString()}.`
        : `Sent to ${p.data.sentCount}. ${p.data.failedCount ? `${p.data.failedCount} failed. ` : ""}`
    );
    setWhen("");
    setMessage("");
    setAttachments([]);
    load();
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-foreground">Broadcasts</h1>
          <p className="text-xs text-muted">
            One message to everyone who wrote to you in the last 24 hours. Instagram
            doesn&apos;t allow automated messages to anyone else.
          </p>
        </div>
        <div className="flex items-end gap-3">
          {accounts.length > 1 && (
            <AccountSelect accounts={accounts} value={accountId} onChange={setAccountId} includeAll={false} />
          )}
          <a
            href={`/api/contacts/export${tag ? `?tag=${encodeURIComponent(tag)}` : ""}`}
            className="rounded border border-border px-4 py-2 text-sm text-foreground hover:bg-surface"
          >
            Contacts CSV
          </a>
        </div>
      </div>

      <section className="panel space-y-3 rounded p-4 sm:p-6">
        <label className="block text-xs text-muted">
          Who
          <select
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            className={`${input} mt-1`}
            aria-label="Who gets it"
          >
            <option value="">Everyone in the window ({data?.reachable ?? 0})</option>
            {data?.tags.map((t) => (
              <option key={t.tag} value={t.tag}>
                Tagged {t.tag} ({t.reachable})
              </option>
            ))}
          </select>
        </label>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="The new sheet is out. Want it?"
          rows={4}
          maxLength={1000}
          className={`${input} resize-none`}
          aria-label="Message"
        />
        <AttachmentPicker value={attachments} onChange={setAttachments} />
        <label className="block text-xs text-muted">
          Send later (optional)
          <input
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className={`${input} mt-1`}
            aria-label="Send at"
          />
          {when && (
            <span className="mt-1 block">
              At that time it goes only to people who wrote to you in the 24 hours before it, not to
              the {reach} in the window now.
            </span>
          )}
        </label>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy || !message.trim() || (reach === 0 && !when)}
            className="rounded bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {busy ? "Sending…" : when ? "Schedule" : `Send to ${reach}`}
          </button>
          {note && <span className="text-xs text-muted">{note}</span>}
        </div>
        <p className="text-xs text-muted">
          {data ? `${data.total} people have written to this account. ` : ""}People you paused in the
          inbox are left out.
        </p>
      </section>

      {data && data.broadcasts.length > 0 && (
        <div className="overflow-x-auto rounded border border-border">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">When</th>
                <th className="px-3 py-2 font-medium">Message</th>
                <th className="px-3 py-2 font-medium">Sent</th>
                <th className="px-3 py-2 font-medium">Not reachable</th>
              </tr>
            </thead>
            <tbody>
              {data.broadcasts.map((b) => (
                <tr key={b.id} className="border-b border-border last:border-0">
                  <td className="whitespace-nowrap px-3 py-2 text-muted">
                    {b.status === "scheduled" && b.scheduledAt
                      ? `Scheduled ${new Date(b.scheduledAt).toLocaleString()}`
                      : new Date(b.createdAt).toLocaleString()}
                  </td>
                  <td className="max-w-xs truncate px-3 py-2">{b.message}</td>
                  <td className="px-3 py-2">{b.sentCount}{b.failedCount ? ` (${b.failedCount} failed)` : ""}</td>
                  <td className="px-3 py-2 text-muted">{b.skippedCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
