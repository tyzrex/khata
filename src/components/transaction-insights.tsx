"use client";

import { LedgerAiReview } from "@/components/ledger-ai-review";
import { useMoneyFormat } from "@/components/use-money-format";
import { useDateFormat } from "@/components/use-date-style";
import type { transactionContext } from "@/lib/ledger-insights";
import type { TransactionDto } from "@/lib/types";

export function TransactionInsights({ entry, context, onCategory }: {
  entry: TransactionDto;
  context: ReturnType<typeof transactionContext>;
  onCategory?: (category: string) => void;
}) {
  const fmt = useMoneyFormat();
  const dates = useDateFormat();
  return (
    <section className="grid min-w-0 gap-2 rounded-xl bg-secondary/45 p-3 text-sm" aria-label="Entry insights">
      <h3 className="font-medium text-display">Entry insights</h3>
      <ul className="grid gap-1 text-muted-foreground">
        {entry.refundOfId && <li>Refund linked to its original purchase.</li>}
        {context.categoryThroughDate !== null && <li>{fmt.money(context.categoryThroughDate)} spent in {entry.category} this month through this date.</li>}
        {context.median !== null && context.previousVisit && entry.source !== "refund" && (
          <li>Typical amount for {entry.merchant} was {fmt.money(context.median)} across {context.merchantSample} earlier {context.merchantSample === 1 ? "entry" : "entries"}. Last recorded {dates.entry(context.previousVisit)}.</li>
        )}
        {entry.type === "transfer" && <li>{entry.destinationAccount ? "Moves money between your accounts." : "This line records the transfer on a single account."}</li>}
        {entry.type === "income" && entry.source !== "refund" && context.median === null && <li>No earlier income entry for this payer in the past year.</li>}
      </ul>
      <LedgerAiReview target={{ kind: "entry", id: entry.id }} onCategory={onCategory} />
    </section>
  );
}
