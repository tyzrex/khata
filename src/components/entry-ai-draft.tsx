"use client";

import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { receiptConfigKey, type ReceiptConfigDto } from "@/components/receipt-reader-card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useMoneyFormat } from "@/components/use-money-format";
import { requestJson } from "@/lib/api-client";
import type { EntryFromText } from "@/server/services/receipt-reader";

export function EntryAiDraft({ onApply }: { onApply: (entry: EntryFromText) => void }) {
  const fmt = useMoneyFormat();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [choice, setChoice] = useState("");
  const [draft, setDraft] = useState<EntryFromText>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const config = useQuery({
    queryKey: receiptConfigKey,
    queryFn: async () => (await requestJson<{ config: ReceiptConfigDto }>("/api/receipts/config")).config,
    enabled: open && !fmt.hidden,
    retry: false,
  });
  const accounts = config.data?.accounts.filter((account) => account.enabled) ?? [];
  const selected = accounts.find(({ id }) => id === choice) ?? accounts[0];

  async function generate() {
    if (busy || !selected || text.trim().length < 3) return;
    setBusy(true);
    setError("");
    setDraft(undefined);
    try {
      const response = await requestJson<{ draft: EntryFromText }>("/api/insights/draft", {
        method: "POST",
        json: { text, accountId: selected.id },
        timeoutMs: 40_000,
      });
      setDraft(response.draft);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not draft this entry.");
    } finally { setBusy(false); }
  }

  return (
    <details className="rounded-xl border border-border bg-card" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-medium">
        <Sparkles className="size-4 text-brand-tint" aria-hidden /> Draft from a description
      </summary>
      <div className="grid gap-3 px-3 pb-3 text-sm">
        {fmt.hidden ? <p className="text-muted-foreground">Show balances to draft an entry with AI.</p>
          : config.isPending ? <p role="status">Loading AI accounts…</p>
          : config.isError ? <p role="alert">Could not load AI accounts. <button className="underline" type="button" onClick={() => void config.refetch()}>Retry</button></p>
          : !selected ? <p>Enable an AI account in <Link className="text-interactive underline" href="/settings?tab=api">Settings</Link>.</p>
          : (
            <>
              <label className="grid gap-1">
                Describe the entry
                <Textarea value={text} onChange={(event) => { setText(event.target.value); setDraft(undefined); }} rows={2}
                  maxLength={500} disabled={busy} placeholder={`18.40 ${fmt.currency} at the supermarket yesterday`} />
              </label>
              <label className="grid gap-1">
                Send description, account labels and category labels to
                <select className="min-h-11 min-w-0 rounded-lg border border-border bg-background px-2"
                  value={selected.id} disabled={busy}
                  onChange={(event) => { setChoice(event.target.value); setDraft(undefined); }}>
                  {accounts.map(({ id, name, provider }) => <option key={id} value={id}>{name} · {provider}</option>)}
                </select>
              </label>
              <Button type="button" variant="outline" className="min-h-11 justify-self-start" disabled={busy || text.trim().length < 3}
                onClick={() => void generate()}>{busy ? "Drafting…" : "Draft entry"}</Button>
              {error && <p role="alert" className="text-destructive">{error}</p>}
              {draft && <div className="grid gap-2 rounded-lg bg-secondary/60 p-2" aria-live="polite">
                {draft.amount === null ? <p>Check or enter the amount in the form.</p>
                  : <p>{fmt.foreign(draft.amount, draft.currency ?? fmt.currency)} · {draft.merchant ?? "Merchant to check"}</p>}
                <p className="text-xs text-muted-foreground">{[draft.type, draft.date, draft.category, draft.account].filter(Boolean).join(" · ") || "Check the remaining fields."}</p>
                <Button type="button" className="min-h-11 justify-self-start" onClick={() => {
                  onApply(draft);
                  setOpen(false);
                  setDraft(undefined);
                  setText("");
                }}>Use in form</Button>
              </div>}
            </>
          )}
      </div>
    </details>
  );
}
