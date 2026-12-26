import assert from "node:assert/strict";
import test from "node:test";
import { dailyAvailability } from "@/lib/daily-review";
import { rankBankMatches } from "@/lib/bank-matching";
import { DEFAULT_STUDENT_PROFILE } from "@/lib/student-planner";
import type { TransactionDto } from "@/lib/types";

const manual: TransactionDto = {
  id: "original", externalId: "manual-one", source: "manual", merchant: "Market", amount: 25,
  currency: "EUR", foreignAmount: null, fxRate: null, type: "expense", date: "2026-12-01",
  category: "Groceries", account: "Bank", note: "Keep", createdAt: "", updatedAt: "",
};

test("availability uses the earliest future payout, includes repeating bills, and excludes future credits", () => {
  const bill = { id: "bill", description: "Weekly", category: "Bills", account: "Bank", amount: 20,
    direction: "expense", nextDate: "2026-12-04", cadence: "weekly", anchorDay: 4, version: 1 };
  const estimate = dailyAvailability({
    rows: [
      manual,
      { ...manual, id: "future", date: "2026-12-18", amount: 1000, type: "income" },
    ],
    accounts: [{ id: "bank", name: "Bank", openingBalance: 200, sortOrder: 1 }],
    bills: [bill, { ...bill, id: "pay", description: "Payday", direction: "income", nextDate: "2026-12-16", cadence: "monthly" }],
    funds: [], profile: DEFAULT_STUDENT_PROFILE, openDebts: 10, today: "2026-12-03", currency: "EUR", rates: {},
  });
  assert.equal(estimate.payday?.date, "2026-12-16");
  assert.deepEqual(estimate.due, { count: 2, total: 40 });
  assert.equal(estimate.safeToSpend, 125);
  assert.deepEqual(estimate.stale, [{ name: "Bank", lastDate: null }]);
});

test("statement suggestions prefer names, preserve an exact entered amount, and exclude other accounts or linked lines", () => {
  const line = { ...manual, merchant: "Market GmbH", date: "2026-12-03" };
  const sameDate = { ...manual, id: "different", merchant: "Other", date: "2026-12-03" };
  assert.deepEqual(rankBankMatches(line, [
    sameDate, manual,
    { ...manual, id: "linked", bankLineKey: "statement-line" },
    { ...manual, id: "elsewhere", account: "Cash" },
    { ...manual, id: "different-date", date: "2026-11-29" },
    { ...manual, id: "different-amount", amount: 25.01 },
  ]).map(({ id }) => id), ["original", "different"]);
});
