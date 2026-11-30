"use client";

import { cn } from "cn";
import { BedDouble, Clapperboard, HandCoins, ListChecks, MessageSquare, Receipt, ShoppingBag, TrainFront, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { effectOf, runsBy, type Expense, type FeedItem, type Settlement, who } from "@/components/splits/ledger-math";
import { useDateFormat } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";

const CATEGORY_LOOK: Record<string, { icon: LucideIcon; color: string }> = {
  Food: { icon: UtensilsCrossed, color: "#f5a524" },
  Transport: { icon: TrainFront, color: "#0ea5e9" },
  Stay: { icon: BedDouble, color: "#7461ff" },
  Shopping: { icon: ShoppingBag, color: "#ec4899" },
  Bills: { icon: Receipt, color: "#8b5cf6" },
  Entertainment: { icon: Clapperboard, color: "#f97316" },
};

/** Tinted icon for a shared expense's category; uncategorised entries get a neutral receipt. */
function CategoryTile({ category }: { category: string | null | undefined }) {
  const look = (category && CATEGORY_LOOK[category]) || { icon: Receipt, color: "#71717a" };
  const Icon = look.icon;
  return (
    <span
      className="flex size-8 shrink-0 items-center justify-center rounded-lg"
      style={{ backgroundColor: `color-mix(in oklab, ${look.color} 14%, transparent)`, color: look.color }}
      aria-hidden
    >
      <Icon className="size-4" />
    </span>
  );
}

function EffectReadout({ expense, selfId, withId }: { expense: Expense; selfId: string; withId?: string }) {
  const fmt = useMoneyFormat();
  const effect = effectOf(expense, selfId, withId);
  if (effect.kind === "none") return <span className="shrink-0 rounded-md bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">{effect.label}</span>;
  const tone = effect.kind === "lent" ? "text-credit" : "text-warning";
  return (
    <span className="flex shrink-0 flex-col items-end leading-tight">
      <span className={cn("text-[12px] font-medium", tone)}>{effect.kind === "lent" ? "you lent" : "you borrowed"}</span>
      <span className={cn("mt-0.5 text-[13px] font-semibold tabular-nums", tone)}>{fmt.money(effect.amount)}</span>
    </span>
  );
}

/**
 * The shared tab, newest first, broken into months. Every expense says who paid and
 * what it meant for you; payments read as a sentence. Expenses open for editing.
 */
export function ExpenseFeed({
  items,
  selfId,
  withId,
  hideGroup,
  onEditExpense,
  onEditSettlement,
}: {
  items: FeedItem[];
  selfId: string;
  /** Narrow "what it meant for you" to one friend. */
  withId?: string;
  /** A group name not worth repeating on every row. */
  hideGroup?: string;
  onEditExpense: (expense: Expense) => void;
  onEditSettlement?: (settlement: Settlement) => void;
}) {
  const dates = useDateFormat();
  const fmt = useMoneyFormat();
  const months = runsBy(items, (item) => dates.monthYear(item.date));

  return (
    <div className="flex flex-col gap-5">
      {months.map((month) => (
        <section key={month.label} aria-label={month.label}>
          <h3 className="deva pb-1.5 text-[12px] font-medium text-muted-foreground">{month.label}</h3>
          <ul className="-mx-2 flex flex-col">
            {month.items.map((item) => (
              <li key={`${item.kind}-${item.id}`}>
                {item.kind === "expense" ? (
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors duration-200 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring active:bg-accent/60"
                    onClick={() => onEditExpense(item.expense)}
                  >
                    <CategoryTile category={item.expense.category} />
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-[14px] font-medium text-display">{item.expense.description}</span>
                        {item.expense.groupName && item.expense.groupName !== hideGroup ? (
                          <span className="hidden shrink-0 rounded-md border border-border px-1.5 py-px text-[10px] font-medium text-muted-foreground sm:inline">{item.expense.groupName}</span>
                        ) : null}
                        {item.expense.items?.length ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-secondary px-1.5 py-px text-[10px] font-medium text-muted-foreground" title={`${item.expense.items.length} receipt items`}>
                            <ListChecks className="size-3" aria-hidden />
                            {item.expense.items.length}
                          </span>
                        ) : null}
                        {item.expense.comments?.length ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-secondary px-1.5 py-px text-[10px] font-medium text-muted-foreground" title={`${item.expense.comments.length} comments`}>
                            <MessageSquare className="size-3" aria-hidden />
                            {item.expense.comments.length}
                          </span>
                        ) : null}
                      </span>
                      <span className="deva mt-0.5 block truncate text-[12px] text-muted-foreground">
                        {item.expense.payers && item.expense.payers.length > 1
                          ? `${item.expense.payers.length} people paid`
                          : `${who(item.expense.paidById, item.expense.paidByName, selfId)} paid`}{" "}
                        <span className="font-medium text-foreground tabular-nums">{fmt.money(item.expense.amount)}</span>
                        {item.expense.foreignAmount != null && item.expense.currency ? (
                          <span> ({fmt.foreign(item.expense.foreignAmount, item.expense.currency)})</span>
                        ) : null}{" "}
                        · {dates.entry(item.date)}
                      </span>
                    </span>
                    <EffectReadout expense={item.expense} selfId={selfId} withId={withId} />
                  </button>
                ) : onEditSettlement ? (
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors duration-200 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring active:bg-accent/60"
                    onClick={() => onEditSettlement(item.settlement)}
                  >
                    <SettlementContent settlement={item.settlement} selfId={selfId} date={dates.entry(item.date)} />
                  </button>
                ) : (
                  <div className="flex items-center gap-3 px-2 py-2">
                    <SettlementContent settlement={item.settlement} selfId={selfId} date={dates.entry(item.date)} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function SettlementContent({ settlement, selfId, date }: { settlement: Settlement; selfId: string; date: string }) {
  const fmt = useMoneyFormat();
  return (
    <>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-credit/12 text-credit" aria-hidden>
        <HandCoins className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-display">
          {who(settlement.fromPersonId, settlement.fromName, selfId)} paid {who(settlement.toPersonId, settlement.toName, selfId, true)}{" "}
          <span className="figure">{fmt.money(settlement.amount)}</span>
        </span>
        <span className="deva mt-0.5 block truncate text-[12px] text-muted-foreground">
          {date} · Payment{settlement.note ? ` · ${settlement.note}` : ""}
        </span>
      </span>
    </>
  );
}
