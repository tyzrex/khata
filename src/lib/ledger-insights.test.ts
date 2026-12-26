import assert from "node:assert/strict";
import test from "node:test";
import { transactionContext } from "./ledger-insights";
import type { TransactionDto } from "./types";

const purchase: TransactionDto = {
  id: "current", externalId: null, date: "2026-12-10", type: "expense", source: "manual",
  amount: 40, category: "Groceries", merchant: "Market", account: "Cash", currency: "EUR", foreignAmount: null, fxRate: null,
  createdAt: "2026-12-10T12:00:00Z", updatedAt: "2026-12-10T12:00:00Z", note: "",
};

test("entry context uses posted expenses and a one-year merchant history", () => {
  const history: TransactionDto[] = [
    purchase,
    { ...purchase, id: "a", amount: 10, date: "2026-12-01", merchant: " market " },
    { ...purchase, id: "b", amount: 20, date: "2026-10-10" },
    { ...purchase, id: "c", amount: 100, date: "2024-12-01" },
    { ...purchase, id: "d", amount: 80, date: "2026-12-17" },
    { ...purchase, id: "e", amount: 10, type: "income", source: "refund" },
  ];
  assert.deepEqual(transactionContext(purchase, history), {
    median: 15,
    merchantSample: 2,
    previousVisit: "2026-12-01",
    categoryThroughDate: 50,
    categoryShare: 0.8,
  });
});
