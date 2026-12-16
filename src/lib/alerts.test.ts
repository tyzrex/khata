import assert from "node:assert/strict";
import test from "node:test";
import { computeSmartAlerts } from "@/lib/alerts";
import { DEFAULT_STUDENT_PROFILE } from "@/lib/student-planner";
import type { TransactionDto } from "@/lib/types";

function tx(partial: Partial<TransactionDto>): TransactionDto {
  return {
    id: partial.id ?? "tx-1",
    externalId: null,
    date: partial.date ?? "2026-12-15",
    type: partial.type ?? "expense",
    amount: partial.amount ?? 10,
    currency: "EUR",
    foreignAmount: null,
    fxRate: null,
    category: partial.category ?? "Groceries",
    merchant: partial.merchant ?? "Netto",
    account: "Girokonto",
    note: "",
    receiptData: null,
    source: "manual",
    createdAt: "2026-12-15T10:00:00Z",
    updatedAt: "2026-12-15T10:00:00Z",
    budgetMonths: partial.budgetMonths ?? 1,
  };
}

test("computeSmartAlerts flags budgets, overdue bills, Minijob cap, and Sperrkonto runway", () => {
  const result = computeSmartAlerts({
    today: "2026-12-16",
    transactions: [
      tx({ id: "t1", date: "2026-12-14", category: "Groceries", amount: 110 }),
      tx({ id: "t2", date: "2026-12-15", category: "Food", merchant: "Mensa", amount: 42 }),
    ],
    budgets: [
      { id: "b1", userId: "u1", category: "Groceries", month: "2026-12-01", spanMonths: 1, amount: 120 },
      { id: "b2", userId: "u1", category: "Food", month: "2026-12-01", spanMonths: 1, amount: 40 },
    ],
    bills: [
      {
        id: "r1",
        userId: "u1",
        description: "Rent",
        direction: "expense",
        amount: 310,
        category: "Rent",
        account: "Girokonto",
        cadence: "monthly",
        nextDate: "2026-12-15",
        anchorDay: 15,
        version: 1,
      },
      {
        id: "r2",
        userId: "u1",
        description: "Phone",
        direction: "expense",
        amount: 10,
        category: "Subscriptions",
        account: "PayPal",
        cadence: "monthly",
        nextDate: "2026-12-17",
        anchorDay: 17,
        version: 1,
      },
    ],
    studentProfile: {
      ...DEFAULT_STUDENT_PROFILE,
      sperrkontoBalance: 1800,
      sperrkontoMonthlyPayout: 992,
      sperrkontoPayoutDay: 1,
      jobMonthlyCap: 556,
    },
    shifts: [
      {
        id: "s1",
        userId: "u1",
        date: "2026-12-10",
        employer: "TU Ilmenau HiWi",
        hours: 38,
        hourlyRate: 13.9,
        grossAmount: 528.2,
        dayType: "exempt",
        loggedTransactionId: null,
        note: "",
        createdAt: new Date(),
      },
    ],
  });

  const ids = result.alerts.map((a) => a.id);
  assert.ok(ids.includes("budget-over:b2"));
  assert.ok(ids.includes("budget-near:b1"));
  assert.ok(ids.includes("bill-overdue:r1"));
  assert.ok(ids.includes("bill-soon:r2"));
  assert.ok(ids.includes("job-near:2026-12"));
  assert.ok(ids.includes("sperrkonto-low:2026-12"));
  // Critical alerts come before warnings
  assert.equal(result.alerts[0]?.severity, "critical");
});

test("computeSmartAlerts computes weekly digest against 4-week rolling baseline", () => {
  const result = computeSmartAlerts({
    today: "2026-12-16",
    transactions: [
      // This week (2026-12-10..2026-12-16)
      tx({ id: "w1", date: "2026-12-12", category: "Groceries", amount: 50 }),
      tx({ id: "w2", date: "2026-12-15", category: "Food", merchant: "Mensa", amount: 10 }),
      // Prior 4 weeks (2026-11-12..2026-12-09) -> total 160 (40/wk), groceries 120 (30/wk)
      tx({ id: "b1", date: "2026-11-15", category: "Groceries", amount: 60 }),
      tx({ id: "b2", date: "2026-11-28", category: "Groceries", amount: 60 }),
      tx({ id: "b3", date: "2026-12-02", category: "Transport", merchant: "DB", amount: 40 }),
    ],
    budgets: [],
    bills: [],
  });

  assert.equal(result.weeklyDigest.thisWeekTotal, 60);
  assert.equal(result.weeklyDigest.avgWeeklyTotal, 40);
  assert.equal(result.weeklyDigest.totalDelta, 20);
  assert.equal(result.weeklyDigest.totalDeltaPct, 50);
  assert.equal(result.weeklyDigest.thisWeekGroceries, 50);
  assert.equal(result.weeklyDigest.avgWeeklyGroceries, 30);
  assert.equal(result.weeklyDigest.hasBaseline, true);
  assert.equal(result.weeklyDigest.txCountThisWeek, 2);
});
