import assert from "node:assert/strict";
import test from "node:test";
import { accountBalances, balanceTrail, computeStats } from "./dashboard";
import {
  scheduledExpenses,
  spendingInputs,
  activeBudgetsForMonth,
  addMonthsToKey,
  billMonthlyEquivalent,
  budgetMonthlyLimit,
  budgetMonthlySpent,
  classifyRecurringBill,
  duplicateCandidates,
  expenseBudgetAllocationForMonth,
  groupRecurringBills,
  nextOccurrence,
  personalSpending,
  previousOccurrence,
  spentByCategoryForMonth,
  spentForBudgetWindow,
} from "./finance";
import { manualTransactionSchema } from "./schemas";
import type { TransactionDto } from "./types";
import type { ShareBook } from "@/db/shares";
const entry = (overrides: Partial<TransactionDto> = {}): TransactionDto => ({
  id: "t",
  externalId: "t",
  date: "2026-10-24",
  type: "expense",
  amount: 3000,
  currency: "NPR",
  foreignAmount: null,
  fxRate: null,
  category: "Food",
  merchant: "Dinner",
  account: "Bank",
  note: "",
  source: "manual",
  createdAt: "2026-10-24T00:00:00.000Z",
  updatedAt: "2026-10-24T00:00:00.000Z",
  ...overrides,
});
test("internal transfers conserve total assets, include openings, and never become income", () => {
  const rows = [
    entry({ type: "transfer", amount: 500, destinationAccount: "Cash" }),
    entry({ id: "income", type: "income", amount: 1000 }),
    entry({ id: "spend", amount: 100 }),
  ];
  const accounts = accountBalances(rows, [
    { name: "Bank", sortOrder: 0, openingBalance: 2000 },
    { name: "Cash", sortOrder: 1, openingBalance: 50 },
  ]);
  assert.equal(accounts.find((a) => a.account === "Bank")?.balance, 2400);
  assert.equal(accounts.find((a) => a.account === "Cash")?.balance, 550);
  const stats = computeStats(rows, { start: "2026-10-01", end: "2026-10-31" }, "2026-10-24");
  assert.equal(stats.credits, 1000);
  assert.equal(stats.net, 900);
  assert.equal(stats.savingsRate, 0.9);
  assert.equal(balanceTrail(rows, stats.series, "2026-10-31", "2026-10-24", 2050).at(-1)?.balance, 2950);
});
test("external transfer direction changes cash, without changing income", () => {
  const rows = [entry({ type: "transfer", amount: 400, transferDirection: "out" })];
  assert.equal(accountBalances(rows)[0]!.balance, -400);
  assert.equal(computeStats(rows, { start: "2026-10-01", end: "2026-10-31" }, "2026-10-24").income, 0);
});
test("API validation refuses self transfers and destinations on expenses", () => {
  assert.equal(manualTransactionSchema.safeParse(entry({ type: "transfer", destinationAccount: "bank" })).success, false);
  assert.equal(manualTransactionSchema.safeParse(entry({ destinationAccount: "Cash" })).success, false);
  assert.equal(manualTransactionSchema.safeParse(entry({ type: "transfer", destinationAccount: "Cash" })).success, true);
});
test("recurrences preserve the original scheduled day across short months and leap years", () => {
  assert.equal(nextOccurrence("2026-01-31", "monthly", 31), "2026-02-28");
  assert.equal(nextOccurrence("2026-02-28", "monthly", 31), "2026-03-31");
  assert.equal(nextOccurrence("2024-02-29", "yearly", 29), "2025-02-28");
  assert.equal(nextOccurrence("2027-02-28", "yearly", 29), "2028-02-29");
  assert.equal(nextOccurrence("2026-12-29", "weekly"), "2027-01-05");
});
test("your share replaces linked charges once and excludes linked repayments", () => {
  const book = {
    self: { id: "me" },
    expenses: [{ date: "2026-10-24", transactionIds: ["t", "t2"], description: "Dinner", category: "Food", splits: [{ personId: "me", amount: 1000 }] }],
    settlements: [{ transaction: { id: "repay" } }],
    joinedGroups: [
      {
        self: { id: "joined-me" },
        expenses: [{ date: "2026-10-24", transactionIds: [], description: "Taxi", category: "Transport", splits: [{ personId: "joined-me", amount: 200 }] }],
      },
    ],
  } as unknown as ShareBook;
  const rows = personalSpending(
    [entry({ amount: 1500 }), entry({ id: "t2", amount: 1500 }), entry({ id: "repay", type: "income", amount: 2000 }), entry({ id: "coffee", amount: 100 })],
    book,
  );
  assert.equal(
    rows.filter((r) => r.type === "expense").reduce((s, r) => s + r.amount, 0),
    1300,
  );
  assert.equal(rows.filter((r) => r.type === "income").length, 0);
});
test("duplicate suggestions preserve direction and do not combine unrelated accounts", () => {
  const duplicates = duplicateCandidates([entry(), entry({ id: "same" }), entry({ id: "other", account: "Cash" })]);
  assert.deepEqual([...duplicates].sort(), ["same", "t"]);
});

test("budget helpers match YYYY-MM-01 budgets against all dates in that month", () => {
  const budgets = [
    { id: "b1", category: "Groceries", month: "2026-12-01", amount: 125 },
    { id: "b2", category: "Food", month: "2026-11-01", amount: 200 },
  ];
  const picked = activeBudgetsForMonth(budgets, "2026-12");
  assert.equal(picked.monthKey, "2026-12");
  assert.equal(picked.budgets.length, 1);
  assert.equal(picked.budgets[0]?.id, "b1");

  const spent = spentByCategoryForMonth(
    [
      { type: "expense", category: "Groceries", date: "2026-12-07", amount: 45.2 },
      { type: "expense", category: "groceries", date: "2026-12-13", amount: 24.8 },
      { type: "expense", category: "Groceries", date: "2026-11-30", amount: 99 },
    ],
    picked.monthKey,
  );
  assert.equal(spent.get("groceries"), 70);
});

test("spread bulk expenses and multi-month budgets balance across consecutive months", () => {
  assert.equal(addMonthsToKey("2026-12", 1), "2027-01");
  assert.equal(addMonthsToKey("2026-12", 2), "2027-02");

  const bulkRice = { type: "expense", category: "Groceries", date: "2026-12-13", amount: 50, budgetMonths: 3 };
  assert.equal(expenseBudgetAllocationForMonth(bulkRice, "2026-12"), 16.67);
  assert.equal(expenseBudgetAllocationForMonth(bulkRice, "2027-01"), 16.67);
  assert.equal(expenseBudgetAllocationForMonth(bulkRice, "2027-02"), 16.66);
  assert.equal(expenseBudgetAllocationForMonth(bulkRice, "2027-03"), 0);

  // Single-month budget of 125 only sees 16.67 of the 50 bulk order in December
  const decSpent = spentByCategoryForMonth([bulkRice], "2026-12");
  assert.equal(decSpent.get("groceries"), 16.67);

  // 3-month quarterly Groceries budget starting Dec covers Jan and Feb and counts the full 50
  const quarterly = { id: "q1", category: "Groceries", month: "2026-12-01", amount: 375, spanMonths: 3 };
  const janActive = activeBudgetsForMonth([quarterly], "2027-01");
  assert.equal(janActive.budgets.length, 1);
  assert.equal(spentForBudgetWindow([bulkRice], quarterly), 50);
  assert.equal(budgetMonthlyLimit(quarterly), 125);
  assert.equal(budgetMonthlySpent([bulkRice], "Groceries", "2026-12"), 16.67);
  assert.equal(budgetMonthlySpent([bulkRice], "Groceries", "2027-01"), 16.67);
});

test("quarterly and semiannual recurring bills advance properly and normalize to monthly equivalents", () => {
  assert.equal(nextOccurrence("2026-11-30", "quarterly", 31), "2027-02-28");
  assert.equal(nextOccurrence("2027-02-28", "quarterly", 31), "2027-05-31");
  assert.equal(nextOccurrence("2026-10-01", "semiannual", 1), "2027-04-01");
  assert.equal(Math.round(billMonthlyEquivalent(55.08, "quarterly") * 100) / 100, 18.36);
  assert.equal(Math.round(billMonthlyEquivalent(165, "semiannual") * 100) / 100, 27.5);
});

test("recurring bills show as paid until nearby dates and group cleanly by month", () => {
  const today = "2026-12-14";
  const bills = [
    { id: "1", nextDate: "2026-12-16", amount: 50, version: 2, direction: "expense" },
    { id: "2", nextDate: "2026-12-28", amount: 15, version: 1, direction: "expense" },
    { id: "3", nextDate: "2027-01-01", amount: 350, version: 2, direction: "expense" },
    { id: "4", nextDate: "2027-01-01", amount: 992, version: 2, direction: "income" },
    { id: "5", nextDate: "2027-03-15", amount: 55.08, version: 1, direction: "expense" },
  ];

  assert.equal(classifyRecurringBill(bills[0]!, today).status, "due_soon");
  assert.equal(classifyRecurringBill(bills[1]!, today).status, "upcoming");
  assert.equal(classifyRecurringBill(bills[2]!, today).status, "paid");
  assert.equal(classifyRecurringBill(bills[4]!, today).status, "scheduled");

  // Once we reach Dec 26 (6 days before Jan 1), the paid January rent automatically becomes due_soon
  assert.equal(classifyRecurringBill(bills[2]!, "2026-12-26").status, "due_soon");

  const groups = groupRecurringBills(bills, today);
  assert.deepEqual(
    groups.map((g) => [g.key, g.items.length, g.expenseTotal, g.incomeTotal]),
    [
      ["due", 1, 50, 0],
      ["current:2026-12", 1, 15, 0],
      ["month:2027-01", 2, 350, 992],
      ["month:2027-03", 1, 55.08, 0],
    ],
  );
});

test("previousOccurrence inverts recurring cadences and refunds reduce category budget spend", () => {
  assert.equal(previousOccurrence("2027-02-28", "monthly", 31), "2027-01-31");
  assert.equal(previousOccurrence("2027-05-31", "quarterly", 31), "2027-02-28");
  assert.equal(previousOccurrence("2027-04-01", "semiannual", 1), "2026-10-01");

  const rows = [
    { type: "expense", category: "Shopping", date: "2026-12-10", amount: 80, source: "manual" },
    { type: "income", category: "Shopping", date: "2026-12-14", amount: 30, source: "refund" },
  ];
  assert.equal(spentByCategoryForMonth(rows, "2026-12").get("shopping"), 50);
  assert.equal(spentForBudgetWindow(rows, { category: "Shopping", month: "2026-12-01", spanMonths: 1 }), 50);

  // Over-refund clamps cleanly at 0 rather than negative spent
  const fullRefundRows = [
    { type: "expense", category: "Shopping", date: "2026-12-10", amount: 25, source: "manual" },
    { type: "income", category: "Shopping", date: "2026-12-14", amount: 25, source: "refund" },
  ];
  assert.equal(spentForBudgetWindow(fullRefundRows, { category: "Shopping", month: "2026-12-01", spanMonths: 1 }), 0);
});

test("available money excludes future pay and counts every bill through payday", () => {
  const bills = [{ direction: "expense", nextDate: "2026-12-03", amount: 10, anchorDay: 3, cadence: "weekly" }];
  assert.deepEqual(scheduledExpenses(bills, "2026-12-24"), { total: 40, count: 4 });
  const result = spendingInputs([
    entry({ date: "2026-12-10", amount: 80, type: "income" }),
    entry({ date: "2026-12-24", amount: 500, type: "income" }),
  ], [], bills, "2026-12-15", "2026-12-24");
  assert.deepEqual(result, { liquidBalance: 80, billsDueBeforePayout: 40 });
});
