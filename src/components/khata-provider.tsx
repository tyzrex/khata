"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, use, useContext, useEffect, useState, type ReactNode } from "react";
import { useFrame } from "@/components/app-frame";
import { accountsKey, categoriesKey, summaryKey, transactionsKey } from "@/components/ledger-query";
import { CommandSearch } from "@/components/command-search";
import { SettleDialog, type SettleDraft } from "@/components/settle-dialog";
import { sharesKey } from "@/components/shares-query";
import { ShareExpenseDialog, type ExpensePrefill } from "@/components/share-expense-dialog";
import { PendingEntries } from "@/components/pending-entries";
import { keepEntryDraft } from "@/lib/entry-drafts";
import { TransactionDialog } from "@/components/transaction-dialog";
import { useLedger } from "@/components/use-ledger";
import { useShares } from "@/components/use-shares";
import { Button } from "@/components/ui/button";
import { submitOnce, IDEMPOTENCY_HEADER } from "@/lib/submit-once";
import { requestJson } from "@/lib/api-client";
import { DEFAULT_BOOK_PREFERENCES, type BookPreferences } from "@/lib/localization";
import type { BalanceScope, ShareBook } from "@/db/shares";
import type { InitialData, KhataSnapshot } from "@/server/initial-data";
import type { TransactionDto } from "@/lib/types";

export const preferencesKey = ["preferences"] as const;

type Debt = Pick<BalanceScope["youOwe"][number], "fromId" | "toId" | "amount">;
type Expense = ShareBook["expenses"][number];
type Settlement = ShareBook["settlements"][number];

function suggestGroup(book: ShareBook, fromId: string, toId: string) {
  const hits = book.groups.filter((group) =>
    [...group.balances.youOwe, ...group.balances.youAreOwed, ...group.balances.others].some((debt) => debt.fromId === fromId && debt.toId === toId),
  );
  return hits.length === 1 ? hits[0]!.id : "";
}

/** A group someone else owns is a book of its own: its people, its expenses, nothing of yours. */
function scopeBook(book: ShareBook, groupId: string | null | undefined) {
  const joined = groupId ? book.joinedGroups.find((group) => group.id === groupId) : undefined;
  if (!joined) return { book, locked: false };
  const scoped: ShareBook = {
    ...book,
    self: joined.self,
    people: joined.people,
    groups: [
      {
        id: joined.id,
        name: joined.name,
        kind: joined.kind,
        simplifyDebts: joined.simplifyDebts,
        archivedAt: joined.archivedAt,
        members: joined.members,
        balances: joined.balances,
      },
    ],
    joinedGroups: [],
    expenses: joined.expenses,
    settlements: joined.settlements,
    links: [],
  };
  return { book: scoped, locked: true };
}

const blankSettle: SettleDraft = { fromId: "", toId: "", amount: "", groupId: "" };

function useKhataState(snapshot: KhataSnapshot) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const ledger = useLedger(snapshot);
  const shares = useShares(snapshot.book);
  const frame = useFrame();
  const preferencesQuery = useQuery({
    queryKey: preferencesKey,
    queryFn: async () => (await requestJson<{ preferences: BookPreferences }>("/api/preferences")).preferences,
    initialData: snapshot.preferences,
  });
  const savePreferencesMutation = useMutation({
    mutationFn: async (next: BookPreferences) => (await requestJson<{ preferences: BookPreferences }>("/api/preferences", { method: "PATCH", json: next })).preferences,
    onSuccess: async (saved) => {
      queryClient.setQueryData(preferencesKey, saved);
      await queryClient.invalidateQueries({ queryKey: summaryKey });
      router.refresh();
    },
  });
  const [composer, setComposer] = useState<{ open: boolean; editing?: TransactionDto; autoOpenReceipt?: boolean }>({ open: false });
  const [expense, setExpense] = useState<{ open: boolean; groupId: string | null; editing?: Expense; prefill?: ExpensePrefill }>({ open: false, groupId: null });
  const [settle, setSettle] = useState<{ open: boolean; draft: SettleDraft; editing?: Settlement }>({ open: false, draft: blankSettle });

  function openSettle(debt: Debt, groupId = "") {
    const book = shares.book;
    const fromId = debt.fromId || book.self.id;
    const toId = debt.toId || book.people.find((person) => person.id !== fromId)?.id || book.self.id;
    setSettle({ open: true, draft: { fromId, toId, amount: debt.amount ? String(debt.amount) : "", groupId: groupId || suggestGroup(book, fromId, toId) } });
  }

  function openSettlement(editing: Settlement) {
    setSettle({
      open: true,
      editing,
      draft: {
        fromId: editing.fromPersonId,
        toId: editing.toPersonId,
        amount: String(editing.amount),
        groupId: editing.groupId ?? "",
      },
    });
  }

  return {
    today: ledger.summary.today,
    preferences: preferencesQuery.data,
    savePreferences: savePreferencesMutation.mutateAsync,
    ledger,
    shares,
    signOut: frame.signOut,
    openAdd: () => setComposer({ open: true, autoOpenReceipt: false }),
    openEdit: (transaction: TransactionDto, options?: { openReceipt?: boolean }) =>
      setComposer({ open: true, editing: transaction, autoOpenReceipt: Boolean(options?.openReceipt) }),
    openExpense: (groupId: string | null, editing?: Expense, prefill?: ExpensePrefill) =>
      setExpense({ open: true, groupId, editing, prefill }),
    openSettle,
    openSettlement,
    inviteActions: { ensureDirect: shares.ensureDirect, createGroup: shares.addGroup, updateGroup: shares.updateGroup, createInvite: shares.createInvite, revokeInvite: shares.revokeInvite },
    loadSample: async () => {
      const result = await ledger.loadSample();
      await shares.reload();
      return result;
    },
    dialogs: { composer, setComposer, expense, setExpense, settle, setSettle },
  };
}

export type Khata = Omit<ReturnType<typeof useKhataState>, "dialogs">;

const KhataContext = createContext<Khata | null>(null);

/** Ledger, share book and the dialogs that write to them. Only usable under a page in the (app) group. */
export function useKhata() {
  const value = useContext(KhataContext);
  if (!value) throw new Error("useKhata must be used inside KhataData");
  return value;
}

/** Book localization preferences, falling back to defaults when rendered outside KhataData. */
export function useBookPreferences(): BookPreferences {
  return useContext(KhataContext)?.preferences ?? DEFAULT_BOOK_PREFERENCES;
}

/**
 * Unwraps the data the layout started reading on the server. Suspends until it
 * arrives, so the route skeleton shows in the meantime instead of a spinner.
 */
export function KhataData({ initial, children }: { initial: Promise<InitialData>; children: ReactNode }) {
  const result = use(initial);
  if (!result.ok) return <Unavailable message={result.error} />;
  return <KhataReady snapshot={result.data}>{children}</KhataReady>;
}

function Unavailable({ message }: { message: string }) {
  const router = useRouter();
  return (
    <section className="max-w-md py-10">
      <h1 className="display text-3xl">The ledger is out of reach</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{message}</p>
      <Button type="button" className="mt-4" onClick={() => router.refresh()}>
        Try again
      </Button>
    </section>
  );
}

/**
 * Hand a newly rendered server snapshot to React Query.
 *
 * `initialData` seeds a query only while it has no data at all, so it covers the
 * first paint and nothing after. That left every later server render — a
 * `router.refresh()` after accepting an invite, after a profile change, the retry
 * on the error screen above — re-fetching a snapshot the layout had already read
 * from the database and then quietly throwing it away. The screen kept showing
 * whatever it had last asked for, which is the shape of bug that reads as
 * "caching is not working".
 *
 * A new snapshot object only arrives when the server actually rendered the layout
 * again, so this cannot fire between a write and its own optimistic update: the
 * dependency stays put for as long as the current render is on screen.
 */
function useSnapshotSync(snapshot: KhataSnapshot) {
  const queryClient = useQueryClient();
  useEffect(() => {
    queryClient.setQueryData(summaryKey, snapshot.summary);
    queryClient.setQueryData(accountsKey, snapshot.accounts);
    queryClient.setQueryData(categoriesKey, snapshot.categories);
    queryClient.setQueryData(transactionsKey, snapshot.transactions);
    queryClient.setQueryData(sharesKey, snapshot.book);
    queryClient.setQueryData(preferencesKey, snapshot.preferences);
  }, [queryClient, snapshot]);
}

function KhataReady({ snapshot, children }: { snapshot: KhataSnapshot; children: ReactNode }) {
  const { dialogs, ...khata } = useKhataState(snapshot);
  const queryClient = useQueryClient();
  const { composer, setComposer, expense, setExpense, settle, setSettle } = dialogs;
  const frame = useFrame();
  useSnapshotSync(snapshot);
  useLaunchActions();
  // The shell's Add and Split buttons (and the installed app's shortcuts) ask through the frame.
  const freshEntry = frame.pending === "add" || frame.pending === "receipt";
  const composerOpen = composer.open || freshEntry;
  const expenseOpen = expense.open || frame.pending === "split";

  const book = khata.shares.book;
  const fresh = frame.pending === "split";
  const expenseScope = scopeBook(book, fresh ? null : (expense.editing?.groupId ?? expense.groupId));
  const liveEditingExpense = fresh
    ? undefined
    : expense.editing
      ? (expenseScope.book.expenses.find((item) => item.id === expense.editing!.id) ?? expense.editing)
      : undefined;
  const settleScope = scopeBook(book, settle.editing?.groupId ?? settle.draft.groupId);

  return (
    <KhataContext value={khata}>
      <PendingEntries owner={frame.user.id} onSaved={async () => {
        await Promise.all([
          khata.ledger.reload(),
          queryClient.invalidateQueries({ queryKey: ["finance"] }),
          queryClient.invalidateQueries({ queryKey: ["grocery-workspace"] }),
        ]);
      }} />
      {children}
      <TransactionDialog
        open={composerOpen}
        owner={frame.user.id}
        today={khata.today}
        accounts={khata.ledger.accounts}
        categories={khata.ledger.categories}
        transaction={freshEntry ? undefined : composer.editing}
        history={khata.ledger.transactions}
        refunded={composer.editing ? khata.ledger.transactions.reduce((sum, row) =>
          row.refundOfId === composer.editing?.id ? sum + (row.foreignAmount ?? row.amount) : sum, 0) : 0}
        autoOpenReceipt={freshEntry ? frame.pending === "receipt" : Boolean(composer.autoOpenReceipt)}
        onOpenChange={(open) => {
          if (!open) frame.clear();
          setComposer((current) => ({ ...current, open }));
        }}
        onSave={khata.ledger.saveTransaction}
        onKeepDraft={(entry) => keepEntryDraft(frame.user.id, khata.preferences.currency, entry)}
        onDelete={khata.ledger.removeTransaction}
        onUnmatch={async (entry) => {
          await requestJson(`/api/transactions/${encodeURIComponent(entry.id)}/match`,
            { method: "DELETE", json: { updatedAt: entry.updatedAt } });
          await khata.ledger.reload();
        }}
        onRefund={async (id, input) => {
          await submitOnce(`refund:${id}`, input, (key) => requestJson(`/api/transactions/${encodeURIComponent(id)}/refund`,
            { method: "POST", json: input, headers: { [IDEMPOTENCY_HEADER]: key } }));
          await Promise.all([
            khata.ledger.reload(),
            queryClient.invalidateQueries({ queryKey: ["finance"] }),
            queryClient.invalidateQueries({ queryKey: ["grocery-workspace"] }),
          ]);
        }}
        onSplit={(transaction) => {
          frame.clear();
          setComposer((current) => ({ ...current, open: false }));
          khata.openExpense(null, undefined, {
            description: transaction.merchant,
            amount: String(transaction.foreignAmount ?? transaction.amount),
            currency: transaction.currency,
            fxRate: transaction.fxRate != null ? String(transaction.fxRate) : "",
            date: transaction.date,
            note: transaction.note,
            transactionIds: [transaction.id],
            receiptData: transaction.receiptData,
          });
        }}
      />
      <ShareExpenseDialog
        open={expenseOpen}
        today={khata.today}
        book={expenseScope.book}
        groupLocked={expenseScope.locked}
        transactions={expenseScope.locked ? [] : khata.ledger.transactions}
        receiptTransactions={khata.ledger.transactions}
        expense={liveEditingExpense}
        prefill={fresh ? undefined : expense.prefill}
        groupId={fresh ? null : expense.groupId}
        onOpenChange={(open) => {
          if (!open) frame.clear();
          setExpense((current) => ({ ...current, open, ...(open ? {} : { prefill: undefined }) }));
        }}
        onSave={khata.shares.saveExpense}
        onDelete={khata.shares.deleteExpense}
      />
      <SettleDialog
        open={settle.open}
        today={khata.today}
        book={settleScope.book}
        groupLocked={settleScope.locked}
        transactions={settleScope.locked ? [] : khata.ledger.transactions}
        draft={settle.draft}
        settlement={settle.editing}
        onOpenChange={(open) => setSettle((current) => ({ ...current, open }))}
        onSave={khata.shares.saveSettlement}
        onDelete={khata.shares.deleteSettlement}
      />
      <CommandSearch
        open={frame.searchOpen}
        onOpenChange={frame.setSearchOpen}
        transactions={khata.ledger.transactions}
        book={book}
        onEdit={khata.openEdit}
        onAdd={khata.openAdd}
        onSplit={() => khata.openExpense(null)}
      />
    </KhataContext>
  );
}

/** `?action=add|split` comes from the installed app's shortcuts. Hand it to the frame once, then drop it from the URL. */
function useLaunchActions() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const frame = useFrame();
  const action = params.get("action");
  useEffect(() => {
    if (action !== "add" && action !== "receipt" && action !== "split") return;
    frame.request(action);
    const rest = new URLSearchParams(params);
    rest.delete("action");
    rest.delete("source");
    const query = rest.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [action, frame, params, pathname, router]);
}
