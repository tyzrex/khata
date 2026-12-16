import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyGroceryCategory,
  collectGroceryProducts,
  computeFoodChannelComparison,
  computeGrocerySpendSummary,
  computePfandBalance,
  estimateBasketByStore,
  extractNormalizedMeasure,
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

test("extractNormalizedMeasure parses single packs, multipacks, and explicit units into kg/L", () => {
  assert.deepEqual(extractNormalizedMeasure("Basmati Reis 500g", 1, null), { baseQty: 0.5, baseUnit: "kg" });
  assert.deepEqual(extractNormalizedMeasure("Mineralwasser 6x1,5L", 1, null), { baseQty: 9, baseUnit: "L" });
  assert.deepEqual(extractNormalizedMeasure("Hafermilch 2x500ml", 2, null), { baseQty: 2, baseUnit: "L" });
  assert.deepEqual(extractNormalizedMeasure("Bananen", 1.25, "kg"), { baseQty: 1.25, baseUnit: "kg" });
  assert.equal(extractNormalizedMeasure("Brötchen", 3, "pcs"), null);
});

test("collectGroceryProducts ranks stores by €/kg when pack sizes differ", () => {
  const products = collectGroceryProducts([
    tx({
      id: "tx-a",
      date: "2026-12-01",
      merchant: "REWE",
      receiptData: {
        items: [{ description: "Basmati Reis 500g", englishDescription: null, amount: 1.99, quantity: 1, unit: "pcs", category: "daily_foods" }],
        taxTip: 0,
        discountTotal: 0,
        detectedTotal: 1.99,
      },
    }),
    tx({
      id: "tx-b",
      date: "2026-12-08",
      merchant: "Kaufland",
      receiptData: {
        items: [{ description: "Basmati Reis 1kg", englishDescription: null, amount: 2.99, quantity: 1, unit: "pcs", category: "daily_foods" }],
        taxTip: 0,
        discountTotal: 0,
        detectedTotal: 2.99,
      },
    }),
  ], {
    aliases: [
      { id: "a1", sourceKey: "basmati reis 500g", canonicalName: "Basmati Reis", category: "daily_foods" },
      { id: "a2", sourceKey: "basmati reis 1kg", canonicalName: "Basmati Reis", category: "daily_foods" },
    ],
  });

  assert.equal(products.length, 1);
  const rice = products[0]!;
  assert.equal(rice.normalizedUnit, "kg");
  assert.equal(rice.cheapestStore, "Kaufland");
  assert.equal(rice.lowestNormalizedPrice, 2.99);
  assert.equal(rice.storeStats[0]?.store, "Kaufland");
  assert.equal(rice.storeStats[0]?.avgNormalizedPrice, 2.99);
  assert.equal(rice.storeStats[1]?.store, "REWE");
  assert.equal(rice.storeStats[1]?.avgNormalizedPrice, 3.98);
});

test("computePfandBalance tracks paid deposit vs negative Leergut returns", () => {
  const pfand = computePfandBalance([
    tx({
      id: "tx-p1",
      merchant: "Netto",
      receiptData: {
        items: [
          { description: "Cola 1,5L", englishDescription: null, amount: 1.29, quantity: 1, unit: "pcs" },
          { description: "Pfand 0,25", englishDescription: null, amount: 0.5, quantity: 2, unit: "pcs" },
        ],
        taxTip: 0,
        discountTotal: 0,
        detectedTotal: 1.79,
      },
    }),
    tx({
      id: "tx-p2",
      merchant: "Netto",
      receiptData: {
        items: [{ description: "Leergut Rückgabe", englishDescription: null, amount: -0.25, quantity: 1, unit: "pcs" }],
        taxTip: 0,
        discountTotal: 0,
        detectedTotal: -0.25,
      },
    }),
  ]);
  assert.equal(pfand.paid, 0.5);
  assert.equal(pfand.returned, 0.25);
  assert.equal(pfand.unreturned, 0.25);
  assert.equal(pfand.receiptCount, 2);
});

test("computeFoodChannelComparison splits groceries, Mensa/thoska, and eating out", () => {
  const comparison = computeFoodChannelComparison(
    [
      tx({ id: "1", date: "2026-12-10", category: "Groceries", merchant: "Netto", amount: 30 }),
      tx({ id: "2", date: "2026-12-11", category: "Food", merchant: "Mensa Ehrenberg", amount: 4.5 }),
      tx({ id: "3", date: "2026-12-12", category: "Food", merchant: "Döner King", amount: 7.5 }),
      tx({ id: "4", date: "2026-10-01", category: "Food", merchant: "Old Pizza", amount: 20 }),
    ],
    "2026-12-16",
    30,
  );
  assert.equal(comparison.total, 42);
  assert.equal(comparison.channels.find((c) => c.id === "groceries")?.spent, 30);
  assert.equal(comparison.channels.find((c) => c.id === "mensa")?.spent, 4.5);
  assert.equal(comparison.channels.find((c) => c.id === "eating_out")?.spent, 7.5);
});
