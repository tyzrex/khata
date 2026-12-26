"use client";

import { ArrowDownRight, ArrowUpRight, ChevronRight } from "lucide-react";
import { LedgerAiReview } from "@/components/ledger-ai-review";
import { useMoneyFormat } from "@/components/use-money-format";
import type { DashboardStats } from "@/lib/dashboard";
import { roundMoney } from "@/lib/money";

export function DashboardInsights({ stats, comparison, previous, today, personal, onCategory }: {
  stats: DashboardStats;
  comparison: DashboardStats | null;
  previous: DashboardStats | null;
  today: string;
  personal: boolean;
  onCategory: (category: string) => void;
}) {
  const fmt = useMoneyFormat();
  const leading = stats.byCategory[0];
  const hasComparison = comparison && previous && (previous.expenseCount > 0 || previous.creditCount > 0);
  const change = hasComparison ? roundMoney(comparison.spent - previous.spent) : null;
  const before = new Map(previous?.byCategory.map((row) => [row.category, row.amount]));
  const driver = hasComparison ? comparison.byCategory.map((row) => ({
    category: row.category, change: roundMoney(row.amount - (before.get(row.category) ?? 0)),
  })).sort((a, b) => b.change - a.change)[0] : null;
  const matchEnd = stats.range.end < today ? stats.range.end : today;

  return (
    <section className="grid min-w-0 gap-3 rounded-2xl bg-card p-3.5 shadow-card sm:p-5" aria-labelledby="insights-title">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <h2 id="insights-title" className="font-semibold text-display">Spending insights</h2>
        <span className="text-xs text-muted-foreground">{personal ? "Your share" : "Cash paid"}</span>
      </div>
      {change !== null && change !== 0 && (
        <div className="flex items-start gap-2 rounded-xl bg-secondary/60 p-3 text-sm">
          {change > 0 ? <ArrowUpRight className="mt-0.5 size-4 shrink-0" aria-hidden /> : <ArrowDownRight className="mt-0.5 size-4 shrink-0" aria-hidden />}
          <div className="min-w-0">
            <p className="font-medium text-display">{fmt.money(Math.abs(change))} {change > 0 ? "more" : "less"} than the previous comparable period</p>
            {change > 0 && driver && driver.change > 0 && (
              <button type="button" className="mt-1 min-h-8 text-left text-interactive underline" onClick={() => onCategory(driver.category)}>
                {driver.category} rose by {fmt.money(driver.change)}
              </button>
            )}
          </div>
        </div>
      )}
      {leading ? (
        <button type="button" onClick={() => onCategory(leading.category)}
          className="flex min-h-12 min-w-0 items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-left hover:bg-secondary/50">
          <span className="min-w-0">
            <span className="block text-xs text-muted-foreground">Largest spending category</span>
            <span className="block wrap-anywhere text-sm font-medium text-display">{leading.category}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5 text-sm tabular-nums">
            {fmt.money(leading.amount)} <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
          </span>
        </button>
      ) : <p className="text-sm text-muted-foreground">No spending in this period.</p>}
      {stats.refunds > 0 && <p className="text-sm text-muted-foreground">Refunds received {fmt.money(stats.refunds)}</p>}
      {!personal && stats.range.start <= matchEnd && (stats.expenseCount > 0 || stats.creditCount > 0) && (
        <LedgerAiReview key={stats.range.start + matchEnd} target={{ kind: "period", start: stats.range.start, end: matchEnd }} />
      )}
    </section>
  );
}
