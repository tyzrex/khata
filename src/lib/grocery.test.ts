import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyGroceryCategory,
  collectGroceryProducts,
  computeGrocerySpendSummary,
  estimateBasketByStore,
  type GroceryAlias,
  type ShoppingBasketItem,
} from "@/lib/grocery";
import type { TransactionDto } from "@/lib/types";

function tx(partial: Partial<TransactionDto>): TransactionDto {
  return {
    id: partial.id ?? "tx-1",
    externalId: null,
    date: partial.date ?? "2026-12-10",
    type: partial.type ?? "expense",
    amount: partial.amount ?? 10,
    currency: partial.currency ?? "EUR",
    foreignAmount: null,
    fxRate: null,
    category: partial.category ?? "Groceries",
    merchant: partial.merchant ?? "REWE",
    account: "Girokonto",
    note: "",
    receiptData: partial.receiptData ?? null,
    source: "manual",
    createdAt: "2026-12-10T10:00:00Z",
    updatedAt: "2026-12-10T10:00:00Z",
  };
}

test("collectGroceryProducts merges aliases, calculates averages, and finds cheapest store", () => {
  const aliases: GroceryAlias[] = [
    { id: "a1", sourceKey: "ja haferdrink", canonicalName: "Oat Milk", category: "dairy" },
    { id: "a2", sourceKey: "rewe bio hafermilch", canonicalName: "Oat Milk", category: "dairy" },
  ];
  const rows: TransactionDto[] = [
    tx({
      id: "t1",
      date: "2026-12-01",
      merchant: "REWE Markt",
      amount: 1.79,
      receiptData: {
        items: [{ description: "REWE Bio Hafermilch", englishDescription: "Oat Milk", amount: 1.79, quantity: 1, unit: "l" }],
        taxTip: 0,
        discountTotal: 0,
        detectedTotal: 1.79,
      },
    }),
    tx({
      id: "t2",
      date: "2026-12-11",
      merchant: "Lidl Filiale 42",
      amount: 2.38,
      receiptData: {
        items: [{ description: "ja Haferdrink", englishDescription: null, amount: 2.38, quantity: 2, unit: "l" }],
        taxTip: 0,
        discountTotal: 0,
        detectedTotal: 2.38,
      },
    }),
  ];

  const products = collectGroceryProducts(rows, { aliases, today: "2026-12-13" });
  assert.equal(products.length, 1);
  const oat = products[0]!;
  assert.equal(oat.description, "Oat Milk");
  assert.equal(oat.category, "dairy");
  assert.equal(oat.purchaseCount, 2);
  assert.equal(oat.totalSpent, 4.17);
  assert.equal(Math.round(oat.avgUnitPrice * 100) / 100, 1.39);
  assert.equal(oat.cheapestStore, "Lidl");
  assert.equal(Math.round(oat.lowestUnitPrice * 100) / 100, 1.19);
  assert.equal(oat.avgDaysBetweenBuys, 10);
  assert.equal(oat.daysSinceLastBuy, 2);
});

test("computeGrocerySpendSummary and estimateBasketByStore compute pacing and cheapest single store", () => {
  const rows: TransactionDto[] = [
    tx({
      id: "t1",
      date: "2026-12-08",
      merchant: "Lidl",
      amount: 3.18,
      receiptData: {
        items: [
          { description: "Hafermilch", englishDescription: "Oat Milk", amount: 1.19, quantity: 1, unit: "l" },
          { description: "Bananen", englishDescription: "Bananas", amount: 1.99, quantity: 1, unit: "kg" },
        ],
        taxTip: 0,
        discountTotal: 0,
        detectedTotal: 3.18,
      },
    }),
    tx({
      id: "t2",
      date: "2026-12-12",
      merchant: "REWE",
      amount: 4.08,
      receiptData: {
        items: [
          { description: "Hafermilch", englishDescription: "Oat Milk", amount: 1.59, quantity: 1, unit: "l" },
          { description: "Bananen", englishDescription: "Bananas", amount: 2.49, quantity: 1, unit: "kg" },
        ],
        taxTip: 0,
        discountTotal: 0,
        detectedTotal: 4.08,
      },
    }),
  ];

  const products = collectGroceryProducts(rows, { today: "2026-12-13" });
  const summary = computeGrocerySpendSummary(rows, products, "2026-12-13", 100);
  assert.equal(summary.thisWeekSpent, 7.26);
  assert.equal(summary.thisMonthSpent, 7.26);
  assert.equal(summary.budgetRemaining, 92.74);

  const basket: ShoppingBasketItem[] = [
    {
      id: "b1",
      name: "Oat Milk",
      normalizedName: "oat milk",
      quantity: 2,
      unit: "l",
      estimatedPrice: null,
      preferredStore: null,
      checked: false,
      source: "manual",
      note: "",
      updatedAt: "2026-12-13T10:00:00Z",
    },
    {
      id: "b2",
      name: "Bananas",
      normalizedName: "bananas",
      quantity: 1,
      unit: "kg",
      estimatedPrice: null,
      preferredStore: null,
      checked: false,
      source: "manual",
      note: "",
      updatedAt: "2026-12-13T10:00:00Z",
    },
  ];

  const estimate = estimateBasketByStore(basket, products);
  assert.equal(estimate.matchedCount, 2);
  assert.equal(estimate.bestSingleStore?.store, "Lidl");
  assert.equal(estimate.bestSingleStore?.total, 4.37);
  assert.equal(estimate.mixedCheapestTotal, 4.37);
  assert.equal(estimate.estimatedTotal, 5.67);
  assert.equal(estimate.potentialSavings, 1.3);
});

test("classifyGroceryCategory separates chocolates/desserts, snacks, meat, and daily foods", () => {
  assert.equal(classifyGroceryCategory("Milka Alpenmilch Schokolade"), "chocolates_desserts");
  assert.equal(classifyGroceryCategory("Funny Frisch Chipsfrisch"), "snacks");
  assert.equal(classifyGroceryCategory("Hähnchenbrust Filet 400g"), "meat_seafood");
  assert.equal(classifyGroceryCategory("Basmati Reis 1kg"), "daily_foods");
});
