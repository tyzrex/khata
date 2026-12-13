"use client";

import { ArrowDownLeft, ChevronRight, CreditCard, Plus, ReceiptText, Scale, Search, SlidersHorizontal, X } from "lucide-react";
import { StatCard } from "@/components/dashboard-parts";
import { useEffect, useState } from "react";
import { DatePicker } from "@/components/date-picker";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SWATCHES, TX_TYPES } from "@/lib/constants";
import { useDateFormat } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";
import type { AccountDto, CategoryDto, TransactionDto } from "@/lib/types";
import { EMPTY_LEDGER_FILTERS, type LedgerFilters } from "@/lib/url-state";

type Link = { transactionId: string; kind: "settlement" | "expense"; title: string; shareAmount: number; bankAmount: number | null };

function groupByDate(rows: TransactionDto[]) {
  const groups: { date: string; items: TransactionDto[]; net: number }[] = [];
  for (const row of rows) {
    const signed = row.destinationAccount ? 0 : row.type === "expense" || (row.type === "transfer" && row.transferDirection === "out") ? -row.amount : row.amount;
    const last = groups.at(-1);
    if (last?.date === row.date) {
      last.items.push(row);
      last.net += signed;
    } else groups.push({ date: row.date, items: [row], net: signed });
  }
  return groups;
}

function totals(rows: TransactionDto[]) {
  let credits = 0;
  let spent = 0;
  for (const row of rows) {
    if (row.type === "expense") spent += row.amount;
    else if (row.type === "income") credits += row.amount;
  }
  return { credits, spent, net: credits - spent };
}

export function Ledger({
  transactions,
  categories,
  accounts,
  filters,
  onFilter,
  onEdit,
  onAddReceipt,
  onAdd,
  onBulkReceipts,
  links,
}: {
  transactions: TransactionDto[];
  categories: CategoryDto[];
  accounts: AccountDto[];
  filters: LedgerFilters;
  onFilter: (filters: LedgerFilters) => void;
  onEdit: (transaction: TransactionDto) => void;
  onAddReceipt?: (transaction: TransactionDto) => void;
  onAdd: () => void;
  onBulkReceipts?: () => void;
  links: Link[];
}) {
  const dates = useDateFormat();
  const fmt = useMoneyFormat();
  const signed = (amount: number) => (Math.abs(amount) < 0.005 ? fmt.money(0) : fmt.money(Math.abs(amount), amount > 0 ? "in" : "out"));
  const [query, setQuery] = useState(filters.q);
  const [syncedQuery, setSyncedQuery] = useState(filters.q);
  const [showFilters, setShowFilters] = useState(false);
  if (filters.q !== syncedQuery) {
    setSyncedQuery(filters.q);
    setQuery(filters.q);
  }
  useEffect(() => {
    if (query === filters.q) return;
    const timer = window.setTimeout(() => onFilter({ ...filters, q: query }), 250);
    return () => window.clearTimeout(timer);
  }, [query, filters, onFilter]);

  const dirty = Boolean(filters.q || filters.from || filters.to || filters.type || filters.category || filters.account || filters.merchant);
  const activeCount = [filters.from, filters.to, filters.type, filters.category, filters.account, filters.merchant].filter(Boolean).length;
  const groups = groupByDate(transactions);
  const settlementIds = new Set(links.filter((l) => l.kind === "settlement").map((l) => l.transactionId));
  const sum = totals(transactions.filter((t) => !settlementIds.has(t.id)));
  const colors = new Map(categories.map((category) => [category.name, category.color]));
  const linksFor = new Map<string, Link[]>();
  for (const link of links) linksFor.set(link.transactionId, [...(linksFor.get(link.transactionId) ?? []), link]);

  const chips = [
    filters.type ? { key: "type", label: filters.type === "credit" ? "Money in" : filters.type[0]!.toUpperCase() + filters.type.slice(1), clear: () => onFilter({ ...filters, type: "" }) } : null,
    filters.account ? { key: "account", label: filters.account, clear: () => onFilter({ ...filters, account: "" }) } : null,
    filters.merchant ? { key: "merchant", label: filters.merchant, clear: () => onFilter({ ...filters, merchant: "" }) } : null,
    filters.category ? { key: "category", label: filters.category, clear: () => onFilter({ ...filters, category: "" }) } : null,
    filters.from ? { key: "from", label: `From ${dates.entry(filters.from)}`, clear: () => onFilter({ ...filters, from: "" }) } : null,
    filters.to ? { key: "to", label: `To ${dates.entry(filters.to)}`, clear: () => onFilter({ ...filters, to: "" }) } : null,
  ].filter((chip) => chip != null);

  return (
    <div className="rise flex flex-col gap-6">
      <PageHeader
        eyebrow="Bank and cash"
        title="Ledger"
        description="Bank and cash lines. Shared splits stay in their own book."
        actions={
          <div className="flex flex-wrap gap-2">
            {onBulkReceipts ? (
              <Button type="button" variant="outline" onClick={onBulkReceipts}>
                <ReceiptText />
                Bulk receipts
              </Button>
            ) : null}
            <Button type="button" onClick={onAdd}>
              <Plus />
              Add entry
            </Button>
          </div>
        }
      />

      <div className="flex flex-col gap-4">
        <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-4" aria-label="Totals for the entries shown" aria-live="polite">
          <StatCard label="Money in" icon={ArrowDownLeft} tone="credit" value={<span className="text-credit">{fmt.money(sum.credits)}</span>} foot="Income and incoming transfers shown" />
          <StatCard label="Money out" icon={CreditCard} tone="negative" value={fmt.money(sum.spent)} foot="Expenses in the entries shown" />
          <StatCard label="Net" icon={Scale} tone={sum.net < 0 ? "warning" : "brand"} value={<span className={sum.net < 0 ? "text-negative" : undefined}>{signed(sum.net)}</span>} foot={sum.net < 0 ? "More went out than came in" : "Kept from what came in"} />
        </section>

        <section className="rounded-3xl bg-card p-4 shadow-card" aria-label="Filters">
          <div className="flex gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Search entries</span>
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search merchant, note, account" className="pl-11" type="search" />
            </label>
            <Button
              type="button"
              variant="outline"
              className="relative shrink-0 gap-2 px-4 lg:hidden"
              aria-expanded={showFilters}
              aria-controls="ledger-filters"
              onClick={() => setShowFilters((value) => !value)}
            >
              <SlidersHorizontal className="size-5" />
              <span className="max-sm:sr-only">Filters</span>
              {activeCount ? <span className="flex size-5 items-center justify-center rounded-md bg-primary text-[13px] font-semibold text-primary-foreground">{activeCount}</span> : null}
            </Button>
          </div>

          <div id="ledger-filters" className={`${showFilters ? "grid" : "hidden"} mt-2 grid-cols-2 gap-2 lg:mt-3 lg:grid lg:grid-cols-5`}>
            <Select
              items={{ all: "All types", credit: "Money in", expense: "Expense", income: "Income", transfer: "Transfer" }}
              value={filters.type || "all"}
              onValueChange={(value) => onFilter({ ...filters, type: value && value !== "all" ? (value as LedgerFilters["type"]) : "" })}
            >
              <SelectTrigger className="w-full" aria-label="Filter by type">
                <SelectValue placeholder="Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                <SelectItem value="credit">Money in</SelectItem>
                {TX_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {type[0]!.toUpperCase() + type.slice(1)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              items={{ all: "All categories", ...Object.fromEntries(categories.map((category) => [category.name, category.name])) }}
              value={filters.category || "all"}
              onValueChange={(value) => onFilter({ ...filters, category: !value || value === "all" ? "" : value })}
            >
              <SelectTrigger className="w-full" aria-label="Filter by category">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {categories.map((category) => (
                  <SelectItem key={category.id} value={category.name}>
                    {category.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              items={{ all: "All accounts", ...Object.fromEntries(accounts.map((account) => [account.name, account.name])) }}
              value={filters.account || "all"}
              onValueChange={(value) => onFilter({ ...filters, account: !value || value === "all" ? "" : value })}
            >
              <SelectTrigger className="w-full" aria-label="Filter by account">
                <SelectValue placeholder="Account" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All accounts</SelectItem>
                {accounts.map((account) => (
                  <SelectItem key={account.id} value={account.name}>
                    {account.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DatePicker aria-label="From date" placeholder="From date" clearable max={filters.to || undefined} value={filters.from} onChange={(from) => onFilter({ ...filters, from })} className="h-10 md:h-9" />
            <DatePicker aria-label="To date" placeholder="To date" clearable min={filters.from || undefined} value={filters.to} onChange={(to) => onFilter({ ...filters, to })} className="h-10 md:h-9" />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2" aria-live="polite">
            <p className="text-[13px] font-medium text-muted-foreground">
              {transactions.length} {transactions.length === 1 ? "entry" : "entries"}
              {dirty ? " matching" : ""}
            </p>
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.clear}
                className="deva inline-flex h-8 items-center gap-1 rounded-lg bg-accent pr-2 pl-3 text-[13px] font-medium text-accent-foreground transition-colors outline-none hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`Remove filter: ${chip.label}`}
              >
                {chip.label}
                <X className="size-4" aria-hidden />
              </button>
            ))}
            {dirty ? (
              <button
                type="button"
                className="ml-auto rounded-xl px-3 py-2 text-[13px] font-medium text-interactive transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  setQuery("");
                  onFilter(EMPTY_LEDGER_FILTERS);
                }}
              >
                Clear all
              </button>
            ) : null}
          </div>
        </section>

        <div>
          {groups.length === 0 ? (
            <section className="flex flex-col items-center rounded-3xl bg-card px-6 py-10 text-center shadow-card">
              <span className="flex size-14 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <ReceiptText className="size-6" aria-hidden />
              </span>
              <h2 className="mt-4 text-base font-semibold tracking-[-0.015em] text-display">{dirty ? "No entries match" : "No entries yet"}</h2>
              <p className="mt-1 max-w-xs text-[13px] leading-5 text-muted-foreground">{dirty ? "Loosen a filter or clear them all to see every line." : "Add your first entry, or load the sample week from Sync."}</p>
              <div className="mt-5 flex gap-2">
                {dirty ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setQuery("");
                      onFilter(EMPTY_LEDGER_FILTERS);
                    }}
                  >
                    Clear filters
                  </Button>
                ) : (
                  <Button type="button" onClick={onAdd}>
                    <Plus />
                    Add entry
                  </Button>
                )}
              </div>
            </section>
          ) : (
            /*
             * One statement, not one card per day. The book is read as a running list, so the
             * days are section bars inside a single rounded sheet rather than separate cards —
             * each with the day's own total — which is what made a long week look like a stack
             * of disconnected boxes.
             */
            <section className="rounded-3xl bg-card shadow-card" aria-label="Entries by day">
              {groups.map((group, index) => (
                <div key={group.date}>
                  <header
                    className={`sticky top-[68px] z-10 flex items-baseline justify-between gap-3 border-b border-border bg-secondary px-4 py-2.5 sm:px-5 lg:top-0 2xl:px-6 ${
                      index === 0 ? "rounded-t-3xl" : ""
                    }`}
                  >
                    <h2 id={`day-${group.date}`} className="deva text-[13px] font-semibold text-display">
                      {dates.entry(group.date)}
                    </h2>
                    <p className="text-[13px] text-foreground/80">
                      <span className="mr-2">
                        {group.items.length} {group.items.length === 1 ? "entry" : "entries"}
                      </span>
                      <span className={`figure ${group.net < 0 ? "text-display" : "text-credit"}`}>{signed(group.net)}</span>
                    </p>
                  </header>
                  <ul className="divide-y divide-border px-2 sm:px-3 2xl:px-4">
                    {group.items.map((transaction, itemIndex) => (
                      <Row
                        key={transaction.id}
                        transaction={transaction}
                        color={colors.get(transaction.category) ?? SWATCHES[itemIndex % SWATCHES.length]!}
                        links={linksFor.get(transaction.id) ?? []}
                        onEdit={onEdit}
                        onAddReceipt={onAddReceipt}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/** One statement line. The whole row opens the editor; the chevron says so on touch screens. */
function Row({
  transaction,
  color,
  links,
  onEdit,
  onAddReceipt,
}: {
  transaction: TransactionDto;
  color: string;
  links: Link[];
  onEdit: (transaction: TransactionDto) => void;
  onAddReceipt?: (transaction: TransactionDto) => void;
}) {
  const fmt = useMoneyFormat();
  const incoming = transaction.type === "income" || (transaction.type === "transfer" && !transaction.destinationAccount && transaction.transferDirection !== "out");
  const itemCount = transaction.receiptData?.items.length ?? 0;
  return (
    <li className="flex items-center gap-1.5">
      <button
        type="button"
        className="group/row flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors duration-200 outline-none hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onEdit(transaction)}
        aria-label={`Edit ${transaction.merchant}, ${fmt.money(transaction.amount, incoming ? "in" : "out")}`}
      >
        <span className="relative flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-[12px] font-semibold text-foreground" aria-hidden>
          {transaction.merchant.trim().slice(0, 1).toUpperCase() || "?"}
          <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full ring-2 ring-card" style={{ background: color }} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-medium text-display">{transaction.merchant}</span>
            {itemCount > 0 ? (
              <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                Receipt · {itemCount}
              </span>
            ) : null}
            {(transaction.budgetMonths ?? 1) > 1 ? (
              <span className="shrink-0 rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground">
                Spread {transaction.budgetMonths} mo
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
            {transaction.category}
            <span className="px-1 text-disabled">·</span>
            {transaction.account}
            {transaction.type === "transfer" ? (
              <>
                <span className="px-1 text-disabled">·</span>{transaction.destinationAccount ? `→ ${transaction.destinationAccount}` : "Unclassified transfer"}
              </>
            ) : null}
            {transaction.foreignAmount != null && transaction.fxRate != null ? (
              <>
                <span className="px-1 text-disabled">·</span>
                <span title={`${fmt.foreign(transaction.foreignAmount, transaction.currency)} at ${fmt.rate(transaction.fxRate)} per ${transaction.currency}`}>
                  {fmt.foreign(transaction.foreignAmount, transaction.currency)} @ {fmt.rate(transaction.fxRate)}
                </span>
              </>
            ) : null}
          </span>
          {transaction.note ? <span className="mt-1 block truncate text-[13px] text-muted-foreground/80">{transaction.note}</span> : null}
          {links.map((link) => (
            <span key={link.kind + link.title} className="mt-1.5 flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-[12px] font-semibold text-accent-foreground">{link.kind === "settlement" ? "Settlement" : "Shared"}</span>
              <span className="truncate text-[13px] text-muted-foreground">
                {link.title}
                {link.kind === "settlement" && link.bankAmount != null && link.bankAmount !== link.shareAmount ? ` · book ${fmt.money(link.shareAmount)}` : ""}
              </span>
            </span>
          ))}
        </span>
        <span className={incoming ? "figure shrink-0 text-right text-[15px] text-credit" : "figure shrink-0 text-right text-[15px] text-display"}>
          {fmt.money(transaction.amount, incoming ? "in" : "out")}
        </span>
        <ChevronRight className="size-5 shrink-0 text-disabled transition-transform duration-200 group-hover/row:translate-x-0.5" aria-hidden />
      </button>
      {transaction.type === "expense" && itemCount === 0 && onAddReceipt ? (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="mr-1 shrink-0"
          onClick={() => onAddReceipt(transaction)}
        >
          <ReceiptText className="size-3" />
          <span className="max-sm:sr-only">+ Receipt</span>
        </Button>
      ) : null}
    </li>
  );
}
