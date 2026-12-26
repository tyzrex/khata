"use client";

import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { receiptConfigKey, type ReceiptConfigDto } from "@/components/receipt-reader-card";
import { Button } from "@/components/ui/button";
import { usePrivacy } from "@/components/use-privacy";
import { requestJson } from "@/lib/api-client";
import { useConnection } from "@/lib/entry-drafts";
import type { LedgerReview } from "@/server/services/receipt-reader";

type ReviewTarget = { kind: "entry"; id: string } | { kind: "period"; start: string; end: string };

export function LedgerAiReview({ target, onCategory }: { target: ReviewTarget; onCategory?: (category: string) => void }) {
  const { hidden } = usePrivacy();
  const online = useConnection();
  const [expanded, setExpanded] = useState(false);
  const [provider, setProvider] = useState("");
  const [applied, setApplied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<LedgerReview>();
  const [error, setError] = useState("");
  const config = useQuery({
    queryKey: receiptConfigKey,
    queryFn: async () => (await requestJson<{ config: ReceiptConfigDto }>("/api/receipts/config")).config,
    enabled: expanded && online && !hidden,
    retry: false,
  });
  const accounts = config.data?.accounts.filter((account) => account.enabled) ?? [];
  const selected = accounts.find(({ id }) => id === provider) ?? accounts[0];

  async function generate() {
    if (!selected || busy || !online || hidden) return;
    setBusy(true);
    setApplied(false);
    setError("");
    try {
      const result = await requestJson<{ review: LedgerReview }>("/api/insights", {
        method: "POST",
        json: { ...target, accountId: selected.id },
        timeoutMs: 40_000,
      });
      setReview(result.review);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not generate the review.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="min-w-0 rounded-2xl border border-border bg-card" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-2xl px-3 text-sm font-medium text-display focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <Sparkles className="size-4 text-brand-tint" aria-hidden />
        {target.kind === "entry" ? "Review this entry with AI" : "Explain cash spending with AI"}
      </summary>
      <div className="grid gap-3 px-3 pb-3 text-sm">
        {hidden ? <p className="text-muted-foreground">Show balances to use AI review.</p>
          : !online ? <p className="text-muted-foreground">Reconnect to use AI review.</p>
          : config.isPending ? <p role="status" className="text-muted-foreground">Loading your AI accounts…</p>
          : config.isError ? <p role="alert" className="text-destructive">Could not load AI accounts. <button className="underline" type="button" onClick={() => void config.refetch()}>Retry</button></p>
          : !selected ? <p className="text-muted-foreground">Enable an AI account in <Link className="text-interactive underline" href="/settings?tab=api">Settings</Link> to generate a review.</p>
          : (
            <>
              <p className="text-muted-foreground">
                {target.kind === "entry"
                  ? "Sends this entry’s merchant, date, amount and category, plus totals and category labels, to the selected account."
                  : "Sends period totals and top category labels to the selected account."}
                {" "}This review excludes notes and receipt images.
              </p>
              <label className="grid gap-1">
                AI account
                <select className="min-h-11 min-w-0 rounded-lg border border-border bg-background px-2"
                  value={selected.id} disabled={busy} onChange={(event) => {
                    setProvider(event.target.value);
                    setReview(undefined);
                    setApplied(false);
                    setError("");
                  }}>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>{account.name} · {account.provider}</option>
                  ))}
                </select>
              </label>
              <Button type="button" variant="outline" className="min-h-11 justify-self-start" disabled={busy} onClick={() => void generate()}>
                {busy ? "Reviewing…" : review ? "Generate again" : "Generate review"}
              </Button>
              {error && <p role="alert" className="wrap-anywhere text-destructive">{error}</p>}
              {review && <div className="grid gap-2 wrap-anywhere" aria-live="polite">
                <p>{review.summary}</p>
                {review.observations.length > 0 && <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                  {review.observations.map((observation, index) => <li key={index}>{observation}</li>)}
                </ul>}
                {review.category && onCategory && (
                  <Button type="button" className="min-h-11 justify-self-start whitespace-normal" variant="secondary" onClick={() => { onCategory(review.category!); setApplied(true); }}>
                    Use {review.category} in form
                  </Button>
                )}
                {applied && <p role="status" className="text-muted-foreground">Category selected. Save the entry to apply it.</p>}
              </div>}
            </>
          )}
      </div>
    </details>
  );
}
