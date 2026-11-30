"use client";

import { ArrowRight, BookOpen, HandCoins, Plus, Search, Users, UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { views } from "@/components/app-shell";
import { useDateFormat } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { ShareBook } from "@/db/shares";
import type { TransactionDto } from "@/lib/types";

export function CommandSearch({
  open,
  onOpenChange,
  transactions,
  book,
  onEdit,
  onAdd,
  onSplit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transactions: TransactionDto[];
  book: ShareBook;
  onEdit: (transaction: TransactionDto) => void;
  onAdd: () => void;
  onSplit: () => void;
}) {
  const router = useRouter();
  const fmt = useMoneyFormat();
  const dates = useDateFormat();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();

  const matchedTransactions = useMemo(() => {
    const list = needle
      ? transactions.filter((t) =>
          `${t.merchant} ${t.category} ${t.account} ${t.destinationAccount ?? ""} ${t.note}`.toLowerCase().includes(needle),
        )
      : transactions;
    return list.slice(0, 6);
  }, [transactions, needle]);

  const matchedPeople = useMemo(() => {
    if (!needle) return [];
    return book.people.filter((p) => !p.isSelf && p.name.toLowerCase().includes(needle)).slice(0, 4);
  }, [book.people, needle]);

  const matchedGroups = useMemo(() => {
    if (!needle) return [];
    return [
      ...book.groups.filter((g) => g.kind === "group" && g.name.toLowerCase().includes(needle)).map((g) => ({ id: g.id, name: g.name })),
      ...book.joinedGroups.filter((g) => g.kind === "group" && g.name.toLowerCase().includes(needle)).map((g) => ({ id: g.id, name: g.name })),
    ].slice(0, 4);
  }, [book.groups, book.joinedGroups, needle]);

  const matchedViews = useMemo(() => {
    if (!needle) return views.slice(0, 5);
    return views.filter((v) => `${v.label} ${v.group}`.toLowerCase().includes(needle)).slice(0, 5);
  }, [needle]);

  function closeAnd(fn: () => void) {
    onOpenChange(false);
    setQuery("");
    fn();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setQuery("");
      }}
    >
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="sr-only">
          <DialogTitle>Search Khata</DialogTitle>
        </DialogHeader>
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search transactions, friends, groups, pages…"
            className="h-8 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
          />
          <kbd className="hidden rounded-md border border-border bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline">
            ESC
          </kbd>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {!needle ? (
            <div className="mb-2">
              <p className="px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground">Quick actions</p>
              <div className="grid grid-cols-2 gap-1.5 px-1">
                <button
                  type="button"
                  onClick={() => closeAnd(onAdd)}
                  className="flex items-center gap-2 rounded-xl bg-secondary/70 px-3 py-2 text-left text-sm font-medium text-display transition-colors hover:bg-secondary"
                >
                  <Plus className="size-4 text-brand-tint" />
                  Add entry
                </button>
                <button
                  type="button"
                  onClick={() => closeAnd(onSplit)}
                  className="flex items-center gap-2 rounded-xl bg-secondary/70 px-3 py-2 text-left text-sm font-medium text-display transition-colors hover:bg-secondary"
                >
                  <HandCoins className="size-4 text-brand-tint" />
                  Split expense
                </button>
              </div>
            </div>
          ) : null}

          {matchedTransactions.length ? (
            <div className="mb-2">
              <div className="flex items-center justify-between px-2.5 py-1.5">
                <p className="text-[12px] font-medium text-muted-foreground">
                  {needle ? "Matching transactions" : "Recent transactions"}
                </p>
                {needle ? (
                  <button
                    type="button"
                    onClick={() => closeAnd(() => router.push(`/ledger?q=${encodeURIComponent(query.trim())}`))}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-interactive hover:underline"
                  >
                    Open in Ledger
                    <ArrowRight className="size-3" />
                  </button>
                ) : null}
              </div>
              <ul className="grid gap-0.5">
                {matchedTransactions.map((tx) => {
                  const incoming = tx.type === "income" || (tx.type === "transfer" && !tx.destinationAccount && tx.transferDirection !== "out");
                  return (
                    <li key={tx.id}>
                      <button
                        type="button"
                        onClick={() => closeAnd(() => onEdit(tx))}
                        className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-secondary"
                      >
                        <BookOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-display">{tx.merchant}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {tx.category} · {tx.account} · {dates.entry(tx.date)}
                          </span>
                        </span>
                        <span className={`figure shrink-0 text-sm ${incoming ? "text-credit" : "text-display"}`}>
                          {fmt.money(tx.amount, incoming ? "in" : "out")}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {matchedPeople.length || matchedGroups.length ? (
            <div className="mb-2">
              <p className="px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground">People & Groups</p>
              <ul className="grid gap-0.5">
                {matchedPeople.map((person) => (
                  <li key={person.id}>
                    <button
                      type="button"
                      onClick={() => closeAnd(() => router.push(`/friends/${encodeURIComponent(person.id)}`))}
                      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm transition-colors hover:bg-secondary"
                    >
                      <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="truncate font-medium text-display">{person.name}</span>
                    </button>
                  </li>
                ))}
                {matchedGroups.map((group) => (
                  <li key={group.id}>
                    <button
                      type="button"
                      onClick={() => closeAnd(() => router.push(`/groups/${encodeURIComponent(group.id)}`))}
                      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm transition-colors hover:bg-secondary"
                    >
                      <UsersRound className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="truncate font-medium text-display">{group.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {matchedViews.length ? (
            <div>
              <p className="px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground">Navigate</p>
              <ul className="grid gap-0.5">
                {matchedViews.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => closeAnd(() => router.push(item.href))}
                      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm transition-colors hover:bg-secondary"
                    >
                      <item.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="flex-1 truncate font-medium text-display">{item.label}</span>
                      <span className="text-xs text-muted-foreground">{item.group}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {needle && !matchedTransactions.length && !matchedPeople.length && !matchedGroups.length && !matchedViews.length ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No matches for “{query}”.</p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
