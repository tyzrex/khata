import assert from "node:assert/strict";
import test from "node:test";
import type { ExpenseDto, PersonDto, SettlementDto } from "@/db/shares/types";
import { buildGroupCsv } from "@/lib/export-shares";
import { computeGroupTotals, expenseMonths, previousMonthKey } from "@/lib/group-totals";
import { buildTaxTipItem, summarizeExpenseItems, validateExpenseItems } from "@/lib/itemized-split";

const self: PersonDto = { id: "self", name: "You", isSelf: true, linkedUserId: null };
const anita: PersonDto = { id: "anita", name: "Anita", isSelf: false, linkedUserId: null };
const sameer: PersonDto = { id: "sameer", name: "Sameer", isSelf: false, linkedUserId: null };

function makeExpense(overrides: Partial<ExpenseDto>): ExpenseDto {
  return {
    id: "e1",
    groupId: "g1",
    groupName: "Trip",
    description: "Dinner",
    date: "2026-11-12",
    amount: 90,
    currency: "EUR",
    foreignAmount: null,
    fxRate: null,
    paidById: "self",
    paidByName: "You",
    payers: null,
    splitMode: "equal",
    items: null,
    category: "Food",
    note: "",
    createdByName: "You",
    updatedByName: null,
    version: 1,
    createdAt: "2026-11-12T10:00:00Z",
    updatedAt: "2026-11-12T10:00:00Z",
    revisions: [],
    comments: [],
    splits: [
      { personId: "self", name: "You", amount: 30, weight: null },
      { personId: "anita", name: "Anita", amount: 30, weight: null },
      { personId: "sameer", name: "Sameer", amount: 30, weight: null },
    ],
    transactionIds: [],
    ...overrides,
  };
}

test("computeGroupTotals filters by month, aggregates multi-payer paid, and breaks down categories", () => {
  const e1 = makeExpense({ id: "e1", date: "2026-11-10", amount: 90, category: "Food" });
  const e2 = makeExpense({
    id: "e2",
    date: "2026-11-15",
    description: "Train",
    amount: 60,
    category: "Transport",
    paidById: "anita",
    paidByName: "Anita",
    payers: [
      { personId: "self", name: "You", amount: 20 },
      { personId: "anita", name: "Anita", amount: 40 },
    ],
    splits: [
      { personId: "self", name: "You", amount: 30, weight: null },
      { personId: "anita", name: "Anita", amount: 30, weight: null },
    ],
  });
  const e3 = makeExpense({ id: "e3", date: "2026-10-05", description: "Hotel", amount: 150, category: null });

  assert.deepEqual(expenseMonths([e1, e2, e3]), ["2026-11", "2026-10"]);
  assert.equal(previousMonthKey("2026-01-15"), "2025-12");

  const nov = computeGroupTotals({
    members: [self, anita, sameer],
    expenses: [e1, e2, e3],
    settlements: [],
    selfId: "self",
    month: "2026-11",
  });
  assert.equal(nov.spend, 150);
  assert.equal(nov.yourShare, 60);
  assert.equal(nov.youPaid, 110);
  assert.deepEqual(
    nov.categories.map((c) => ({ category: c.category, spend: c.spend, pct: c.pct })),
    [
      { category: "Food", spend: 90, pct: 60 },
      { category: "Transport", spend: 60, pct: 40 },
    ],
  );
  const all = computeGroupTotals({
    members: [self, anita, sameer],
    expenses: [e1, e2, e3],
    settlements: [],
    selfId: "self",
    month: "all",
  });
  assert.equal(all.spend, 300);
  assert.equal(all.categories.find((c) => c.category === "Other")?.spend, 150);
});

test("buildGroupCsv escapes formulas, quotes commas, and includes foreign currency & multi-payer", () => {
  const expense = makeExpense({
    description: '=SUM(1,2), "Lunch"',
    currency: "USD",
    foreignAmount: 100,
    fxRate: 0.9,
    payers: [
      { personId: "self", name: "You", amount: 50 },
      { personId: "anita", name: "Anita", amount: 40 },
    ],
  });
  const settlement: SettlementDto = {
    id: "s1",
    groupId: "g1",
    groupName: "Trip",
    fromPersonId: "anita",
    toPersonId: "self",
    fromName: "Anita",
    toName: "You",
    amount: 25,
    currency: "EUR",
    foreignAmount: null,
    fxRate: null,
    date: "2026-11-16",
    note: "Bank transfer",
    createdByName: "You",
    updatedByName: null,
    version: 1,
    createdAt: "2026-11-16T10:00:00Z",
    updatedAt: "2026-11-16T10:00:00Z",
    transaction: null,
  };
  const csv = buildGroupCsv({
    groupName: "Trip",
    baseCurrency: "EUR",
    expenses: [expense],
    settlements: [settlement],
  });
  assert.match(csv, /^Type,Date,Group,Description/);
  assert.match(csv, /"'=SUM\(1,2\), ""Lunch"""/);
  assert.match(csv, /You \(50\.00\); Anita \(40\.00\)/);
  assert.match(csv, /Settlement,2026-11-16,Trip,Anita paid You/);
});

test("summarizeExpenseItems and buildTaxTipItem produce valid itemized receipts", () => {
  const items = [
    {
      description: "Pizza",
      amount: 20,
      splitMode: "equal" as const,
      splits: [
        { personId: "self", amount: 10, weight: null },
        { personId: "anita", amount: 10, weight: null },
      ],
    },
    {
      description: "Wine",
      amount: 10,
      splitMode: "equal" as const,
      splits: [{ personId: "anita", amount: 10, weight: null }],
    },
  ];
  const base = summarizeExpenseItems(items);
  assert.equal(base.total, 30);
  const tax = buildTaxTipItem("Tax & tip", 6, base.splits, "proportional");
  assert.ok(tax);
  const fullItems = [...items, tax];
  const finalSummary = summarizeExpenseItems(fullItems);
  assert.equal(finalSummary.total, 36);
  validateExpenseItems(fullItems, finalSummary.total, finalSummary.splits);
});
