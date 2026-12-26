"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useFrame } from "@/components/app-frame";
import { useKhata } from "@/components/khata-provider";
import { PageHeader } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { useDateFormat } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";
import { requestJson } from "@/lib/api-client";
import { reviewLedger } from "@/lib/daily-review";
import { toast } from "@/lib/status";
import type { FinanceData } from "@/db/finance";
import type { TransactionDto } from "@/lib/types";

const dismissalEvent = "khata:review-dismissed";
function subscribeDismissed(listener: () => void) {
  window.addEventListener(dismissalEvent, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(dismissalEvent, listener);
    window.removeEventListener("storage", listener);
  };
}
function readRaw(key: string) {
  try { return localStorage.getItem(key) ?? "[]"; } catch { return "[]"; }
}
function parseDismissed(raw: string): string[] {
  try {
    const saved: unknown = JSON.parse(raw);
    return Array.isArray(saved) ? saved.filter((value) => typeof value === "string") : [];
  } catch {
    return [];
  }
}

export function ReviewView() {
  const { ledger, openEdit, today } = useKhata();
  const { user } = useFrame();
  const fmt = useMoneyFormat();
  const dates = useDateFormat();
  const key = "khata.review." + user.id;
  const raw = useSyncExternalStore(subscribeDismissed, () => readRaw(key), () => "[]");
  const hidden = new Set(parseDismissed(raw));
  const [count, setCount] = useState(12);
  const [busy, setBusy] = useState<string>();
  const finance = useQuery({ queryKey: ["finance"], queryFn: () => requestJson<FinanceData>("/api/finance") });
  const review = useMemo(() => reviewLedger(ledger.transactions, finance.data?.bills ?? [], today), [ledger.transactions, finance.data?.bills, today]);

  function dismiss(id: string) {
    try {
      localStorage.setItem(key, JSON.stringify([...new Set([...parseDismissed(readRaw(key)), id])].slice(-200)));
      window.dispatchEvent(new Event(dismissalEvent));
    } catch { toast.error("This browser could not save the dismissal."); }
  }

  async function check(row: TransactionDto) {
    if (busy) return;
    setBusy(row.id);
    try {
      await requestJson("/api/finance", {
        method: "POST",
        json: { action: "reconcile", id: row.id, reviewed: true, updatedAt: row.updatedAt },
      });
      await ledger.reload();
      toast.success("Statement entry checked");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not check the statement entry.");
    } finally { setBusy(undefined); }
  }

  const alerts = [
    ...review.bank.map(({ row, candidate }) => ({
      id: `bank:${row.id}`, row, title: candidate ? "Imported entry may already be logged" : "Imported entry to check",
      detail: candidate ? `Same amount as ${candidate.merchant} on ${dates.entry(candidate.date)}.` : "Check this against your bank statement.",
      candidate, isBank: true,
    })),
    ...review.duplicates.map((row) => ({
      id: `duplicate:${row.id}`, row, title: "Possible duplicate", detail: "Another entry has the same date, account, merchant, and amount.", candidate: undefined, isBank: false,
    })),
    ...review.recurringChanges.map(({ row, previous, current }) => ({
      id: `price:${row.id}`, row, title: "Possible recurring price change",
      detail: `${fmt.foreign(previous, row.currency)} previously · ${fmt.foreign(current, row.currency)} this time`, candidate: undefined, isBank: false,
    })),
  ].filter((alert) => !hidden.has(alert.id));

  return (
    <div className="grid gap-4">
      <PageHeader title="Review" eyebrow="Ledger checks" description="Check upcoming bills and entries from the last 90 days."
        actions={<Link className={buttonVariants({ variant: "outline", className: "min-h-11" })} href="/sync">Import a statement</Link>} />
      {finance.isError && <p role="alert" className="text-sm text-destructive">Upcoming bills could not load. <button className="underline" onClick={() => void finance.refetch()}>Retry</button></p>}
      {review.upcoming.length > 0 && (
        <section className="rounded-2xl bg-card p-4 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-display">Bills due this week</h2>
            <Link className="inline-flex min-h-11 items-center text-sm text-interactive" href="/finance?tab=bills">Manage bills</Link>
          </div>
          <ul className="divide-y divide-border">
            {review.upcoming.map((bill) => <li key={bill.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
              <span>{bill.description} <span className="text-muted-foreground">· {dates.entry(bill.nextDate)}</span></span>
              <span>{fmt.money(bill.amount)}</span>
            </li>)}
          </ul>
        </section>
      )}
      <section className="grid gap-2" aria-label="Entries to review">
        {alerts.length === 0 && <p className="rounded-2xl bg-card p-4 text-sm text-muted-foreground">You’re caught up on ledger checks.</p>}
        {alerts.slice(0, count).map((alert) => (
          <article key={alert.id} className="grid gap-2 rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap justify-between gap-1">
              <h2 className="text-sm font-semibold text-display">{alert.title}</h2>
              <span className="text-sm text-muted-foreground">{fmt.money(alert.row.amount)}</span>
            </div>
            <p className="text-sm">{alert.row.merchant} · {dates.entry(alert.row.date)} · {alert.row.account}</p>
            <p className="text-xs text-muted-foreground">{alert.detail}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" type="button" className="min-h-10" onClick={() => openEdit(alert.row)}>Open entry</Button>
              {alert.candidate && <Button variant="outline" type="button" className="min-h-10" onClick={() => { if (alert.candidate) openEdit(alert.candidate); }}>Open possible match</Button>}
              {alert.isBank
                ? <Button type="button" className="min-h-10" variant="secondary" disabled={Boolean(busy)} onClick={() => void check(alert.row)}>Mark checked</Button>
                : <Button type="button" className="min-h-10" variant="ghost" onClick={() => dismiss(alert.id)}>Dismiss suggestion</Button>}
            </div>
          </article>
        ))}
        {alerts.length > count && <Button type="button" variant="outline" onClick={() => setCount(count + 12)}>Show more</Button>}
        {hidden.size > 0 && <Button type="button" variant="ghost" className="justify-self-start" onClick={() => {
          try { localStorage.removeItem(key); } catch {}
          window.dispatchEvent(new Event(dismissalEvent));
        }}>Show dismissed suggestions</Button>}
      </section>
    </div>
  );
}
