"use client";

import { ArrowUpRight, CalendarClock, ChevronDown, ListChecks } from "lucide-react";
import Link from "next/link";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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
    <section aria-label="Payday and review" className="rounded-xl border border-border bg-card">
      <Collapsible className="grid grid-cols-[minmax(0,1fr)_auto] items-center">
        <CollapsibleTrigger
          type="button"
          className="group flex min-h-12 min-w-0 items-center gap-2 rounded-l-xl px-3 py-2 text-left hover:bg-secondary/50 focus-visible:outline-2 focus-visible:outline-ring sm:gap-3"
        >
          <CalendarClock className="hidden size-4 shrink-0 text-muted-foreground sm:block" aria-hidden />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-2">
            <span className="text-xs font-medium text-muted-foreground">
              {payday ? "Available until payday" : "Available over the next 30 days"}
            </span>
            <span className="wrap-anywhere text-sm font-semibold tabular-nums text-display">
              {hasBalance ? fmt.money(safeToSpend) : "Estimate unavailable"}
            </span>
            {payday && <span className="hidden text-xs text-muted-foreground sm:inline">· {dates.entry(payday.date)}</span>}
            {missingRates.length > 0 && <span className="text-xs text-muted-foreground">FX pending</span>}
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-aria-expanded:rotate-180 motion-reduce:transition-none" aria-hidden />
        </CollapsibleTrigger>
        <Link href="/review" aria-label={recent ? `Review, ${recent} unchecked bank entries` : "Review"} className="flex min-h-11 items-center gap-1.5 border-l border-border px-3 text-xs font-medium text-interactive hover:bg-secondary/50 focus-visible:outline-2 focus-visible:outline-ring sm:px-4 sm:text-sm">
          <ListChecks className="size-4 shrink-0" aria-hidden /> Review{recent > 0 ? ` · ${recent}` : ""}
        </Link>
        <CollapsibleContent className="col-span-full space-y-3 border-t border-border px-3 py-3 sm:px-4">
          <p className="text-xs text-muted-foreground">
            {payday
              ? `${payday.name} · ${dates.entry(payday.date)}. Estimate based on recorded balances.`
              : "Estimate based on recorded balances. Add recurring income to plan through payday."}
          </p>
          {hasBalance ? (
            <>
              <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                <div><dt className="text-muted-foreground">Available accounts</dt><dd className="mt-1 font-medium">{fmt.money(liquidBalance)}</dd></div>
                <div><dt className="text-muted-foreground">Bills due · {due.count}</dt><dd className="mt-1 font-medium">{fmt.money(due.total)}</dd></div>
                <div><dt className="text-muted-foreground">Savings reserve</dt><dd className="mt-1 font-medium">{fmt.money(monthlySinkingReserve)}</dd></div>
                <div><dt className="text-muted-foreground">Open debts</dt><dd className="mt-1 font-medium">{fmt.money(Math.max(0, reserved - due.total - monthlySinkingReserve))}</dd></div>
              </dl>
              {nextBill && <p className="text-sm text-muted-foreground">
                {nextBill.nextDate < today ? "Past due" : "Next bill"} · {nextBill.description} · {dates.entry(nextBill.nextDate)} · {fmt.money(nextBill.amount)}
              </p>}
              {missingRates.length > 0 && <p className="text-xs text-muted-foreground">Waiting for exchange rates for {missingRates.join(", ")}.</p>}
              {stale.length > 0 && <p className="text-xs text-muted-foreground">
                <Link className="text-interactive underline" href="/accounts">Check statement coverage</Link> for {stale.slice(0, 3).map((item) => item.name).join(", ")}{stale.length > 3 ? ` and ${stale.length - 3} more` : ""}.
              </p>}
            </>
          ) : <p className="text-sm text-muted-foreground">Add an opening balance or import a statement to calculate this estimate.</p>}
          <Link href="/finance?tab=bills" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-interactive">
            Bills and payday <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
