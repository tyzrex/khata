"use client";

import { ArrowRightLeft, CreditCard, Landmark, ListChecks, MessageSquare, Receipt, Search } from "lucide-react";
import { useState } from "react";
import { StatCard } from "@/components/dashboard-parts";
import { PageHeader } from "@/components/page-header";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ShareBook } from "@/db/shares";
import { useDateFormat } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";
import { effectOf } from "@/components/splits/ledger-math";
import { Button } from "@/components/ui/button";

type Expense = ShareBook["expenses"][number];
type Settlement = ShareBook["settlements"][number];

type Item = { kind: "expense"; date: string; id: string; expense: Expense } | { kind: "settlement"; date: string; id: string; settlement: Settlement };

const modeLabel: Record<Expense["splitMode"], string> = {
  equal: "Split equally",
  exact: "Exact amounts",
  shares: "By shares",
  percent: "By percent",
  adjust: "With adjustments",
  quantity: "By quantity",
};

/** What an expense did to you: lent the others' part, borrowed your part, or nothing. */
function yourSide(expense: Expense, selfId: string) {
  const effect = effectOf(expense, selfId);
  if (effect.kind === "lent") return { tone: "owed" as const, label: "you lent", amount: effect.amount };
  if (effect.kind === "borrowed") return { tone: "owe" as const, label: "you borrowed", amount: effect.amount };
  const mine = expense.splits.find((split) => split.personId === selfId)?.amount ?? 0;
  return { tone: "none" as const, label: effect.kind === "none" ? effect.label : "not involved", amount: mine };
}

function groupByDay(items: Item[]) {
  const days: { date: string; items: Item[] }[] = [];
  for (const item of items) {
    const last = days.at(-1);
    if (last && last.date === item.date) last.items.push(item);
    else days.push({ date: item.date, items: [item] });
  }
  return days;
}

export function ActivityView({
  book,
  onEditExpense,
  onEditSettlement,
}: {
  book: ShareBook;
  onEditExpense: (expense: Expense) => void;
  onEditSettlement: (settlement: Settlement) => void;
}) {
  const dates = useDateFormat();
  const fmt = useMoneyFormat();
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "expense" | "settlement">("all");
  const [groupFilter, setGroupFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");

  const allExpenses = [...book.expenses, ...book.joinedGroups.flatMap((group) => group.expenses)];
  const allSettlements = [...book.settlements, ...book.joinedGroups.flatMap((group) => group.settlements)];

  const allItems: Item[] = [
    ...allExpenses.map((expense) => ({ kind: "expense" as const, date: expense.date, id: expense.id, expense })),
    ...allSettlements.map((settlement) => ({ kind: "settlement" as const, date: settlement.date, id: settlement.id, settlement })),
  ].sort((a, b) => b.date.localeCompare(a.date) || (a.kind === b.kind ? 0 : a.kind === "settlement" ? -1 : 1));

  const groupOptions: Record<string, string> = Object.fromEntries([
    ["all", "All groups"],
    ...Array.from(
      new Map(
        allItems
          .map((item) => (item.kind === "expense" ? [item.expense.groupId, item.expense.groupName] : [item.settlement.groupId, item.settlement.groupName]))
          .filter((entry): entry is [string, string] => Boolean(entry[0] && entry[1])),
      ).entries(),
    ),
  ]);

  const categoryOptions: Record<string, string> = Object.fromEntries([
    ["all", "All categories"],
    ...[...new Set(allExpenses.map((expense) => expense.category).filter((value): value is string => Boolean(value)))]
      .sort((a, b) => a.localeCompare(b))
      .map((cat) => [cat, cat]),
  ]);

  const needle = query.trim().toLowerCase();
  const filtered = allItems.filter((item) => {
    if (typeFilter !== "all" && item.kind !== typeFilter) return false;
    if (groupFilter !== "all") {
      const gid = item.kind === "expense" ? item.expense.groupId : item.settlement.groupId;
      if (gid !== groupFilter) return false;
    }
    if (categoryFilter !== "all") {
      if (item.kind !== "expense" || item.expense.category !== categoryFilter) return false;
    }
    if (!needle) return true;
    const haystack =
      item.kind === "expense"
        ? `${item.expense.description} ${item.expense.note} ${item.expense.paidByName} ${item.expense.groupName ?? ""} ${item.expense.category ?? ""}`
        : `${item.settlement.fromName} ${item.settlement.toName} ${item.settlement.note} ${item.settlement.groupName ?? ""}`;
    return haystack.toLowerCase().includes(needle);
  });

  const days = groupByDay(filtered);
  const sharedTotal = allExpenses.reduce((sum, expense) => sum + expense.amount, 0);
  const paid = allExpenses.filter((expense) =>
    expense.payers?.length ? expense.payers.some((payer) => payer.personId === book.self.id) : expense.paidById === book.self.id,
  );
  const paidCount = paid.length;
  const youPaid = allExpenses.reduce((sum, expense) => {
    if (expense.payers?.length) return sum + (expense.payers.find((payer) => payer.personId === book.self.id)?.amount ?? 0);
    return expense.paidById === book.self.id ? sum + expense.amount : sum;
  }, 0);
  const settledTotal = allSettlements.reduce((sum, settlement) => sum + settlement.amount, 0);
  const hasFilter = Boolean(needle) || typeFilter !== "all" || groupFilter !== "all" || categoryFilter !== "all";

  return (
    <div className="rise flex flex-col gap-6">
      <PageHeader eyebrow="Shared history" title="Activity" description="Shared expenses and the payments that settled them. Bank imports are not listed here." />
      {allItems.length === 0 ? (
        <Empty className="rounded-3xl border border-dashed border-border bg-card">
          <EmptyHeader>
            <EmptyTitle>No shared history</EmptyTitle>
            <EmptyDescription>Add a shared expense from a group, or record a settlement.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-4" aria-label="Shared summary">
            <StatCard label="Shared expenses" icon={Receipt} tone="brand" value={String(allExpenses.length)} foot={`${fmt.money(sharedTotal)} in total`} />
            <StatCard label="You paid" icon={CreditCard} tone="warning" value={fmt.money(youPaid)} foot={`${paidCount} ${paidCount === 1 ? "expense" : "expenses"} covered by you`} />
            <StatCard label="Settled up" icon={ArrowRightLeft} tone="credit" value={fmt.money(settledTotal)} foot={`${allSettlements.length} ${allSettlements.length === 1 ? "payment" : "payments"}`} />
          </section>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-card p-3 shadow-card">
            <div className="relative min-w-48 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                aria-label="Search shared activity"
                placeholder="Search description, person, note…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="pl-9"
              />
            </div>
            <div className="flex h-10 items-center rounded-lg border border-border bg-secondary/70 p-0.5" role="group" aria-label="Filter by entry type">
              {(
                [
                  ["all", "All"],
                  ["expense", "Expenses"],
                  ["settlement", "Payments"],
                ] as const
              ).map(([id, text]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={typeFilter === id}
                  onClick={() => setTypeFilter(id)}
                  className={`h-full rounded-md px-2.5 text-xs font-medium ${typeFilter === id ? "bg-card text-display ring-1 ring-border" : "text-muted-foreground hover:text-display"}`}
                >
                  {text}
                </button>
              ))}
            </div>
            {Object.keys(groupOptions).length > 1 ? (
              <Select value={groupFilter} items={groupOptions} onValueChange={(value) => value && setGroupFilter(value)}>
                <SelectTrigger className="w-auto min-w-36 text-xs" aria-label="Filter by group">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(groupOptions).map(([id, label]) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {Object.keys(categoryOptions).length > 1 ? (
              <Select value={categoryFilter} items={categoryOptions} onValueChange={(value) => value && setCategoryFilter(value)}>
                <SelectTrigger className="w-auto min-w-36 text-xs" aria-label="Filter by category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(categoryOptions).map(([id, label]) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </div>

          {filtered.length === 0 ? (
            <Empty className="rounded-3xl border border-dashed border-border bg-card">
              <EmptyHeader>
                <EmptyTitle>No matching entries</EmptyTitle>
                <EmptyDescription>Try clearing your search or filters.</EmptyDescription>
              </EmptyHeader>
              {hasFilter ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setQuery("");
                    setTypeFilter("all");
                    setGroupFilter("all");
                    setCategoryFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              ) : null}
            </Empty>
          ) : (
            <ol className="overflow-hidden rounded-3xl bg-card shadow-card">
              {days.map((day) => (
                <li key={day.date} className="border-b border-border last:border-b-0">
                  <h2 className="deva flex items-baseline justify-between border-b border-border bg-secondary/50 px-5 py-2 text-[12px] font-semibold text-muted-foreground">
                    <span>{dates.entry(day.date)}</span>
                    <span className="font-medium text-disabled">
                      {day.items.length} {day.items.length === 1 ? "entry" : "entries"}
                    </span>
                  </h2>
                  <ul className="divide-y divide-border px-2.5 py-1">
                    {day.items.map((item) =>
                      item.kind === "expense" ? (
                        <ExpenseRow key={item.id} expense={item.expense} selfId={book.self.id} onOpen={() => onEditExpense(item.expense)} />
                      ) : (
                        <SettlementRow key={item.id} settlement={item.settlement} selfId={book.self.id} onOpen={() => onEditSettlement(item.settlement)} />
                      ),
                    )}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}

function ExpenseRow({ expense, selfId, onOpen }: { expense: Expense; selfId: string; onOpen: () => void }) {
  const fmt = useMoneyFormat();
  const side = yourSide(expense, selfId);
  const payerText =
    expense.payers && expense.payers.length > 1
      ? `${expense.payers.length} people paid`
      : `${expense.paidById === selfId ? "You" : expense.paidByName} paid`;
  return (
    <li>
      <button type="button" className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors duration-200 outline-none hover:bg-secondary focus-visible:bg-secondary" onClick={onOpen}>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground" aria-hidden>
          <Receipt className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[14px] font-medium text-display">{expense.description}</span>
            {expense.items?.length ? (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-secondary px-1.5 py-px text-[10px] font-medium text-muted-foreground">
                <ListChecks className="size-3" aria-hidden />
                {expense.items.length}
              </span>
            ) : null}
            {expense.comments?.length ? (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-secondary px-1.5 py-px text-[10px] font-medium text-muted-foreground">
                <MessageSquare className="size-3" aria-hidden />
                {expense.comments.length}
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
            {payerText} {fmt.money(expense.amount)}
            {expense.foreignAmount != null && expense.currency ? ` (${fmt.foreign(expense.foreignAmount, expense.currency)})` : ""}
            {expense.groupName ? ` · ${expense.groupName}` : ""} · {modeLabel[expense.splitMode]}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end">
          <span className="text-[12px] font-medium text-muted-foreground">{side.label}</span>
          {side.tone === "none" ? (
            <span className="figure text-sm text-muted-foreground">{side.amount ? fmt.money(side.amount) : "—"}</span>
          ) : (
            <span className={side.tone === "owed" ? "figure text-sm text-credit" : "figure text-sm text-warning"}>{fmt.money(side.amount)}</span>
          )}
        </span>
      </button>
    </li>
  );
}

function SettlementRow({ settlement, selfId, onOpen }: { settlement: Settlement; selfId: string; onOpen: () => void }) {
  const fmt = useMoneyFormat();
  const bank = settlement.transaction;
  const from = settlement.fromPersonId === selfId ? "You" : settlement.fromName;
  const to = settlement.toPersonId === selfId ? "you" : settlement.toName;
  return (
    <li>
      <button
        type="button"
        className="flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors duration-200 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onOpen}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-credit/12 text-credit" aria-hidden>
          <ArrowRightLeft className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium text-display">
            {from} paid {to}
          </span>
          <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
            Settlement{settlement.groupName ? ` · ${settlement.groupName}` : ""}
          </span>
          {bank ? (
            <span className="mt-1 flex items-center gap-1.5 text-[13px] text-disabled">
              <Landmark className="size-3 shrink-0" aria-hidden />
              <span className="truncate">
                {bank.merchant} {fmt.money(bank.amount)}
                {bank.amount !== settlement.amount ? ` · ${fmt.money(Math.abs(bank.amount - settlement.amount))} apart` : ""}
              </span>
            </span>
          ) : null}
          {settlement.note ? <span className="mt-1 block text-[13px] leading-5 text-muted-foreground">{settlement.note}</span> : null}
        </span>
        <span className="figure shrink-0 text-[15px] text-credit">{fmt.money(settlement.amount)}</span>
      </button>
    </li>
  );
}
