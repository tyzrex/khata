import { roundMoney } from "@/lib/money";
import type { ShareBook } from "@/db/shares";
import { formatMoney } from "@/lib/format";
import type { BookPreferences } from "@/lib/localization";
import type { TransactionDto } from "@/lib/types";
import { netOf } from "@/server/agent/plan";

const COMPAT_PREFS: Pick<BookPreferences, "currency" | "locale"> = { currency: "NPR", locale: "en-IN" };

/** Read-side shapes for the agent API: flat, named, and with a sentence a bot can repeat. */

export type GroupView = {
  id: string;
  name: string;
  owned: boolean;
  owner: string | null;
  members: string[];
  memberDetails: { id: string; name: string }[];
  net: number;
  summary: string;
  balances: string[];
  totalSpent: number;
  expenseCount: number;
};

export function groupViews(book: ShareBook, prefs: Pick<BookPreferences, "currency" | "locale"> = COMPAT_PREFS): GroupView[] {
  const owned = book.groups
    .filter((group) => group.kind === "group")
    .map((group) => {
      const expenses = book.expenses.filter((expense) => expense.groupId === group.id);
      return view(group.id, group.name, true, null, group.members, book.self.id, group.balances, expenses, prefs);
    });
  const joined = book.joinedGroups
    .filter((group) => group.kind === "group")
    .map((group) => view(group.id, group.name, false, group.ownerName, group.members, group.self.id, group.balances, group.expenses, prefs));
  return [...owned, ...joined];
}

function view(
  id: string,
  name: string,
  owned: boolean,
  owner: string | null,
  members: { id: string; name: string }[],
  selfId: string,
  balances: ShareBook["overall"],
  expenses: ShareBook["expenses"],
  prefs: Pick<BookPreferences, "currency" | "locale">,
): GroupView {
  const net = netOf(balances);
  const lines = [
    ...balances.youAreOwed.map((debt) => `${debt.fromName} owes you ${formatMoney(debt.amount, prefs)}`),
    ...balances.youOwe.map((debt) => `You owe ${debt.toName} ${formatMoney(debt.amount, prefs)}`),
    ...balances.others.map((debt) => `${debt.fromName} owes ${debt.toName} ${formatMoney(debt.amount, prefs)}`),
  ];
  return {
    id,
    name,
    owned,
    owner,
    members: members.map((member) => (member.id === selfId ? "You" : member.name)),
    memberDetails: members.map((member) => ({ id: member.id, name: member.id === selfId ? "You" : member.name })),
    net,
    summary: Math.abs(net) < 0.005 ? balances.youOwe.length || balances.youAreOwed.length ? `Your net balance is zero in "${name}"; payments remain open` : `You are settled up in "${name}"` : net > 0 ? `You are owed ${formatMoney(net, prefs)} in "${name}"` : `You owe ${formatMoney(-net, prefs)} in "${name}"`,
    balances: lines,
    totalSpent: roundMoney(expenses.reduce((total, expense) => total + expense.amount, 0)),
    expenseCount: expenses.length,
  };
}

export type ExpenseView = {
  id: string;
  date: string;
  description: string;
  amount: number;
  group: string | null;
  groupId: string | null;
  paidBy: string;
  splitMode: string;
  version: number;
  paidById: string;
  items: { description: string; amount: number; splitMode: string; shares: { personId: string; name: string; amount: number; weight: number | null }[] }[];
  category: string | null;
  shares: { personId: string; name: string; amount: number; weight: number | null }[];
  yourShare: number;
  note: string;
  summary: string;
};

/** Every shared expense you can see, newest first: your book and every book you joined. */
export function expenseViews(book: ShareBook, prefs: Pick<BookPreferences, "currency" | "locale"> = COMPAT_PREFS): ExpenseView[] {
  const own = book.expenses.map((expense) => expenseView(expense, book.self.id, prefs));
  const joined = book.joinedGroups.flatMap((group) => group.expenses.map((expense) => expenseView(expense, group.self.id, prefs)));
  return [...own, ...joined].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

/** Exported so a single expense fetched by id is shaped identically to a listed one. */
export function expenseView(expense: ShareBook["expenses"][number], selfId: string, prefs: Pick<BookPreferences, "currency" | "locale"> = COMPAT_PREFS): ExpenseView {
  const label = (id: string, name: string) => (id === selfId ? "You" : name);
  const paidBy = label(expense.paidById, expense.paidByName);
  const yourShare = expense.splits.find((split) => split.personId === selfId)?.amount ?? 0;
  return {
    id: expense.id,
    date: expense.date,
    description: expense.description,
    amount: expense.amount,
    group: expense.groupName,
    groupId: expense.groupId,
    paidBy,
    splitMode: expense.splitMode,
    version: expense.version,
    paidById: expense.paidById,
    items: (expense.items ?? []).map((item) => ({ description: item.description, amount: item.amount, splitMode: item.splitMode, shares: item.splits.map((share) => ({ ...share, name: label(share.personId, expense.splits.find((split) => split.personId === share.personId)?.name ?? "Someone") })) })),
    category: expense.category,
    shares: expense.splits.map((split) => ({ personId: split.personId, name: label(split.personId, split.name), amount: split.amount, weight: split.weight })),
    yourShare,
    note: expense.note,
    summary: `${expense.date}: ${paidBy} paid ${formatMoney(expense.amount, prefs)} for "${expense.description}"${expense.groupName ? ` in ${expense.groupName}` : ""}; your share ${formatMoney(yourShare, prefs)}`,
  };
}

/** Spent is expenses only; credited is income, matching the dashboard. */
export function transactionTotals(rows: TransactionDto[]) {
  const sum = (filter: (row: TransactionDto) => boolean) => roundMoney(rows.filter(filter).reduce((total, row) => total + row.amount, 0));
  return { count: rows.length, spent: sum((row) => row.type === "expense"), credited: sum((row) => row.type === "income") };
}

export function transactionSentence(row: TransactionDto, prefs: Pick<BookPreferences, "currency" | "locale"> = COMPAT_PREFS) {
  const verb = row.type === "expense" ? "Spent" : row.type === "income" ? "Received" : "Transfer of";
  return `${verb} ${formatMoney(row.amount, prefs)} — ${row.merchant} (${row.category}, ${row.account}) on ${row.date}`;
}
