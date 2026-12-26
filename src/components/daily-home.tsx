"use client";

import { ArrowUpRight, CalendarClock, ListChecks } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { dashboardDebts } from "@/components/dashboard-shares";
import { useDateFormat } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";
import { addDays } from "@/lib/dashboard";
import { dailyAvailability } from "@/lib/daily-review";
import type { FinanceData } from "@/db/finance";
import type { ShareBook } from "@/db/shares";
import type { AccountDto, TransactionDto } from "@/lib/types";

export function DailyHome({ today, rows, accounts, book, finance, rates }: {
  today: string;
  rows: TransactionDto[];
  accounts: AccountDto[];
  book: ShareBook | null;
  finance: FinanceData;
  rates: Record<string, number>;
}) {
  const fmt = useMoneyFormat();
  const dates = useDateFormat();
  const availability = useMemo(() => dailyAvailability({
    rows, accounts, today, currency: fmt.currency, rates, bills: finance.bills, funds: finance.sinkingFunds,
    profile: finance.studentProfile, openDebts: book
      ? dashboardDebts(book).filter((debt) => !debt.incoming).reduce((sum, debt) => sum + debt.amount, 0)
      : 0,
  }), [accounts, book, finance, fmt.currency, rates, rows, today]);
  const { payday, due, monthlySinkingReserve, liquidBalance, reserved, safeToSpend, stale, missingRates } = availability;
  const hasBalance = rows.some((row) => row.date <= today) || accounts.some((account) => account.openingBalance);
  const cutoff = addDays(today, -90);
  const recent = rows.filter((row) => row.date >= cutoff && row.date <= today && row.source === "csv" && !row.reconciledAt).length;
  const nextBill = finance.bills.filter((bill) => bill.direction !== "income" && bill.nextDate <= availability.through)
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate))[0];
  return (
    <section className="rounded-2xl bg-card p-4 shadow-card sm:p-5" aria-labelledby="daily-plan">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="daily-plan" className="font-semibold text-display">
            {payday ? "Available until payday" : "Available over the next 30 days"}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {payday ? `${payday.name} · ${dates.entry(payday.date)}` : "Add a recurring income date to plan through payday."}
          </p>
        </div>
        <Link href="/review" aria-label={recent ? `Review, ${recent} unchecked bank entries` : "Review"} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-3 text-sm text-interactive">
          <ListChecks className="size-4" aria-hidden /> Review{recent > 0 ? ` · ${recent}` : ""}
        </Link>
      </div>
      {hasBalance ? (
        <>
          <p className="mt-2 wrap-anywhere text-3xl font-semibold tabular-nums text-display">{fmt.money(safeToSpend)}</p>
          <p className="mt-1 text-sm text-muted-foreground">Estimated from recorded balances.</p>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div><dt className="text-muted-foreground">Available accounts</dt><dd className="mt-1 font-medium">{fmt.money(liquidBalance)}</dd></div>
            <div><dt className="text-muted-foreground">Bills due · {due.count}</dt><dd className="mt-1 font-medium">{fmt.money(due.total)}</dd></div>
            <div><dt className="text-muted-foreground">Savings reserve</dt><dd className="mt-1 font-medium">{fmt.money(monthlySinkingReserve)}</dd></div>
            <div><dt className="text-muted-foreground">Open debts</dt><dd className="mt-1 font-medium">{fmt.money(Math.max(0, reserved - due.total - monthlySinkingReserve))}</dd></div>
          </dl>
          {nextBill && <p className="mt-3 text-sm text-muted-foreground">
            {nextBill.nextDate < today ? "Past due" : "Next bill"} · {nextBill.description} · {dates.entry(nextBill.nextDate)} · {fmt.money(nextBill.amount)}
          </p>}
          {missingRates.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Waiting for exchange rates for {missingRates.join(", ")}.</p>}
          {stale.length > 0 && <p className="mt-3 text-xs text-muted-foreground">
            <Link className="text-interactive underline" href="/accounts">Check statement coverage</Link> for {stale.slice(0, 3).map((item) => item.name).join(", ")}{stale.length > 3 ? ` and ${stale.length - 3} more` : ""}.
          </p>}
        </>
      ) : <p className="mt-3 text-sm text-muted-foreground">Add an opening balance or import a statement to calculate this estimate.</p>}
      <Link href="/finance?tab=bills" className="mt-3 inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-interactive">
        <CalendarClock className="size-4" aria-hidden /> Bills and payday <ArrowUpRight className="size-3.5" aria-hidden />
      </Link>
    </section>
  );
}
