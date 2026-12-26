"use client";

import { CloudOff, FileClock } from "lucide-react";
import { useState } from "react";
import { ResponsiveOverlay } from "@/components/responsive-overlay";
import { Button } from "@/components/ui/button";
import { useMoneyFormat } from "@/components/use-money-format";
import { requestJson } from "@/lib/api-client";
import { removeEntryDraft, useConnection, useEntryDrafts, type EntryDraft } from "@/lib/entry-drafts";
import { IDEMPOTENCY_HEADER } from "@/lib/submit-once";
import { toast } from "@/lib/status";

export function PendingEntries({ owner, onSaved }: { owner: string; onSaved: () => Promise<unknown> }) {
  const online = useConnection();
  const drafts = useEntryDrafts(owner);
  const fmt = useMoneyFormat();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function save(draft: EntryDraft) {
    if (!online || saving) return;
    setSaving(draft.id);
    setError("");
    try {
      await requestJson("/api/transactions", {
        method: "POST",
        json: draft.entry,
        headers: {
          [IDEMPOTENCY_HEADER]: draft.id,
          "x-khata-draft-owner": owner,
          "x-khata-draft-currency": draft.baseCurrency,
        },
      });
      removeEntryDraft(owner, draft.id);
      if (drafts.length === 1) setOpen(false);
      toast.success("Draft posted to ledger");
      await onSaved();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not post this draft.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <>
      {(!online || drafts.length > 0) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-1.5">
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            {online ? <FileClock className="size-4" aria-hidden /> : <CloudOff className="size-4" aria-hidden />}
            {!online ? "Offline · You can keep new entries for later" : "Unsent entries"}
          </div>
          {drafts.length > 0 && <Button variant="outline" type="button" className="min-h-10" onClick={() => setOpen(true)}>
            Review {drafts.length} {drafts.length === 1 ? "draft" : "drafts"}
          </Button>}
        </div>
      )}
      <ResponsiveOverlay open={open} onOpenChange={setOpen} title="Unsent entries"
        description="Drafts stay in this tab until you post or discard them. They are cleared when you sign out and are excluded from your balances.">
        {!online && <p className="mb-3 text-sm text-muted-foreground">Reconnect to post these entries.</p>}
        {error && <p className="mb-3 text-sm text-destructive" role="alert">{error}</p>}
        <ul className="grid gap-2">
          {drafts.map((draft) => (
            <li className="grid gap-2 rounded-xl border border-border p-3" key={draft.id}>
              <div className="flex min-w-0 flex-wrap justify-between gap-1">
                <strong className="wrap-anywhere">{draft.entry.merchant}</strong>
                <span>{fmt.foreign(draft.entry.amount, draft.baseCurrency)}</span>
              </div>
              <p className="text-xs text-muted-foreground">{draft.entry.date} · {draft.entry.category} · {draft.entry.account}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={!online || Boolean(saving)} onClick={() => void save(draft)}>
                  {saving === draft.id ? "Posting…" : "Post entry"}
                </Button>
                <Button type="button" variant="ghost" disabled={Boolean(saving)} onClick={() => {
                  removeEntryDraft(owner, draft.id);
                  if (drafts.length === 1) setOpen(false);
                }}>Discard draft</Button>
              </div>
            </li>
          ))}
        </ul>
      </ResponsiveOverlay>
    </>
  );
}
