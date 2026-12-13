import type { ShareBook } from "@/db/shares/types";
import {
  classifyGroceryCategory,
  GROCERY_CATEGORIES,
  GROCERY_CATEGORY_LABELS,
  normalizeGroceryCategory,
  normalizeGroceryName,
  type GroceryCategory,
} from "@/lib/grocery-categories";
import { addMonthsToKey, budgetMonthKey, expenseBudgetAllocationForMonth } from "@/lib/finance";
import { monthBounds, roundMoney, weekBounds } from "@/lib/period";
import type { TransactionDto } from "@/lib/types";

export {
  classifyGroceryCategory,
  GROCERY_CATEGORIES,
  GROCERY_CATEGORY_LABELS,
  normalizeGroceryCategory,
  normalizeGroceryName,
  type GroceryCategory,
};

export const PANTRY_STATUSES = ["stocked", "low", "out"] as const;
export type PantryStatus = (typeof PANTRY_STATUSES)[number];

export type GroceryAlias = {
  id: string;
  sourceKey: string;
  canonicalName: string;
  category: string | null;
};

export type PantryItem = {
  id: string;
  name: string;
  normalizedName: string;
  quantity: number;
  unit: string | null;
  status: PantryStatus;
  category: GroceryCategory;
  source: string;
  updatedAt: string;
};

export type ShoppingBasketItem = {
  id: string;
  name: string;
  normalizedName: string;
  quantity: number;
  unit: string | null;
  estimatedPrice: number | null;
  preferredStore: string | null;
  checked: boolean;
  source: string;
  note: string;
  updatedAt: string;
};

export type GroceryPurchase = {
  transactionId: string;
  date: string;
  merchant: string;
  description: string;
  englishDescription: string | null;
  amount: number;
  quantity: number;
  unit: string | null;
  currency: string;
  fromSplit?: boolean;
};

export type StorePriceStat = {
  store: string;
  count: number;
  avgUnitPrice: number;
  latestPrice: number;
  latestUnitPrice: number;
  latestDate: string;
};

export type GroceryProduct = {
  key: string;
  sourceKey: string;
  description: string;
  englishDescription: string | null;
  unit: string | null;
  currency: string;
  category: GroceryCategory;
  purchases: GroceryPurchase[];
  purchaseCount: number;
  totalSpent: number;
  avgPrice: number;
  avgUnitPrice: number;
  latestPrice: number;
  latestUnitPrice: number;
  lowestUnitPrice: number;
  highestUnitPrice: number;
  cheapestStore: string | null;
  storeStats: StorePriceStat[];
  avgDaysBetweenBuys: number | null;
  daysSinceLastBuy: number | null;
};

export type GrocerySpendSummary = {
  thisWeekSpent: number;
  lastWeekSpent: number;
  thisMonthSpent: number;
  lastMonthSpent: number;
  monthTrips: number;
  avgBasketSize: number;
  monthlyBudget: number | null;
  budgetRemaining: number | null;
  dailySafeSpend: number | null;
  daysLeftInMonth: number;
  weeklyHistory: { weekStart: string; label: string; spent: number; trips: number }[];
  storeTotals: { store: string; spent: number; trips: number }[];
  categoryTotals: { category: GroceryCategory; spent: number; count: number }[];
  receiptCount: number;
};

export type BasketEstimate = {
  estimatedTotal: number;
  matchedCount: number;
  unmatchedCount: number;
  bestSingleStore: { store: string; total: number; coveredItems: number } | null;
  mixedCheapestTotal: number;
  potentialSavings: number;
  itemMatches: Record<
    string,
    {
      estimatedUnitPrice: number;
      estimatedLineTotal: number;
      cheapestStore: string | null;
      latestStore: string | null;
      currency: string;
    }
  >;
};

export function normalizeStoreName(merchant: string): string {
  const cleaned = merchant.trim().replace(/\s+/g, " ");
  if (!cleaned) return "Store not recorded";
  if (/netto/i.test(cleaned)) return "Netto";
  if (/kaufland/i.test(cleaned)) return "Kaufland";
  if (/rewe/i.test(cleaned)) return "REWE";
  if (/edeka/i.test(cleaned)) return "EDEKA";
  if (/lidl/i.test(cleaned)) return "Lidl";
  if (/aldi/i.test(cleaned)) return "Aldi";
  if (/penny/i.test(cleaned)) return "Penny";
  if (/dm\b/i.test(cleaned)) return "dm";
  if (/rossmann/i.test(cleaned)) return "Rossmann";
  if (/alnatura/i.test(cleaned)) return "Alnatura";
  return cleaned;
}

export function comparableUnit(unit: string | null) {
  const normalized = (unit ?? "pcs").toLocaleLowerCase().replace(/\.$/, "");
  return /^(pc|pcs|piece|pieces|stk|st|item|items)$/.test(normalized) ? "pcs" : normalized;
}

function dayDiff(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

function shiftIsoDate(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function groceryUnitPrice(purchase: Pick<GroceryPurchase, "amount" | "quantity">) {
  const quantity = purchase.quantity > 0 ? purchase.quantity : 1;
  return purchase.amount / quantity;
}

export function groceryUnitLabel(purchase: Pick<GroceryPurchase, "unit" | "quantity">) {
  return purchase.unit ?? (purchase.quantity !== 1 ? "pcs" : null);
}

/** Build a personal catalog from itemized grocery receipts (personal + unlinked itemized splits). */
export function collectGroceryProducts(
  transactions: TransactionDto[],
  options?: {
    aliases?: GroceryAlias[];
    sharedExpenses?: ShareBook["expenses"];
    selfPersonId?: string;
    today?: string;
  },
): GroceryProduct[] {
  const aliasMap = new Map((options?.aliases ?? []).map((alias) => [alias.sourceKey, alias]));
  const grouped = new Map<string, { sourceKey: string; englishDescription: string | null; currency: string; purchases: GroceryPurchase[]; categoryOverride: string | null }>();
  const receiptTxIds = new Set<string>();

  const pushPurchase = (
    sourceName: string,
    englishDescription: string | null,
    amount: number,
    quantity: number,
    unit: string | null,
    currency: string,
    transactionId: string,
    date: string,
    merchant: string,
    fromSplit = false,
    itemCategory?: string | null,
  ) => {
    const description = sourceName.trim().replace(/\s+/g, " ");
    if (!description || /pfand|leergut|einwegpfand/i.test(description)) return;
    const rawKey = normalizeGroceryName(description);
    if (!rawKey) return;
    const alias = aliasMap.get(rawKey);
    const canonical = alias?.canonicalName.trim() || description;
    const canonicalKey = normalizeGroceryName(canonical);
    const key = [canonicalKey, comparableUnit(unit), currency].join("|");
    const purchase: GroceryPurchase = {
      transactionId,
      date,
      merchant,
      description: canonical,
      englishDescription,
      amount,
      quantity: quantity > 0 ? quantity : 1,
      unit,
      currency,
      fromSplit,
    };
    const resolvedCategory = alias?.category ?? (itemCategory && itemCategory !== "other" ? itemCategory : null);
    const existing = grouped.get(key);
    if (existing) {
      existing.purchases.push(purchase);
      if (!existing.englishDescription && englishDescription) existing.englishDescription = englishDescription;
      if (!existing.categoryOverride && resolvedCategory) existing.categoryOverride = resolvedCategory;
      else if (alias?.category) existing.categoryOverride = alias.category;
    } else {
      grouped.set(key, {
        sourceKey: rawKey,
        englishDescription,
        currency,
        purchases: [purchase],
        categoryOverride: resolvedCategory,
      });
    }
  };

  for (const transaction of transactions) {
    if (transaction.type !== "expense" || !transaction.receiptData) continue;
    receiptTxIds.add(transaction.id);
    const currency = transaction.currency.toUpperCase();
    for (const item of transaction.receiptData.items) {
      pushPurchase(
        item.description,
        item.englishDescription ?? null,
        item.amount,
        item.quantity || 1,
        item.unit?.trim() || null,
        currency,
        transaction.id,
        transaction.date,
        transaction.merchant,
        false,
        item.category ?? null,
      );
    }
  }

  if (options?.sharedExpenses && options.selfPersonId) {
    for (const expense of options.sharedExpenses) {
      if (!expense.items?.length) continue;
      if (expense.transactionIds.some((id) => receiptTxIds.has(id))) continue;
      const currency = (expense.currency ?? "EUR").toUpperCase();
      for (const item of expense.items) {
        if (/tax\s*&\s*tip/i.test(item.description)) continue;
        const mySplit = item.splits.find((split) => split.personId === options.selfPersonId);
        if (!mySplit || mySplit.amount <= 0) continue;
        const totalQty = item.quantity ?? 1;
        const myRatio = item.amount > 0 ? mySplit.amount / item.amount : 1;
        const myQty = totalQty * myRatio;
        pushPurchase(
          item.description,
          null,
          mySplit.amount,
          myQty > 0 ? myQty : 1,
          item.unit?.trim() || null,
          currency,
          `split:${expense.id}`,
          expense.date,
          expense.description,
          true,
        );
      }
    }
  }

  const today = options?.today;
  return [...grouped.entries()]
    .map(([key, entry]) => {
      entry.purchases.sort((a, b) => b.date.localeCompare(a.date) || b.transactionId.localeCompare(a.transactionId));
      const latest = entry.purchases[0]!;
      const totalSpent = roundMoney(entry.purchases.reduce((sum, p) => sum + p.amount, 0));
      const totalQty = entry.purchases.reduce((sum, p) => sum + (p.quantity > 0 ? p.quantity : 1), 0);
      const avgPrice = roundMoney(totalSpent / entry.purchases.length);
      const avgUnitPrice = totalQty > 0 ? totalSpent / totalQty : avgPrice;

      const byStore = new Map<string, GroceryPurchase[]>();
      let lowestUnit = Number.POSITIVE_INFINITY;
      let highestUnit = 0;
      let cheapestStore: string | null = null;

      for (const purchase of entry.purchases) {
        const unitPrice = groceryUnitPrice(purchase);
        const store = normalizeStoreName(purchase.merchant);
        if (unitPrice < lowestUnit) {
          lowestUnit = unitPrice;
          cheapestStore = store;
        }
        if (unitPrice > highestUnit) highestUnit = unitPrice;
        byStore.set(store, [...(byStore.get(store) ?? []), purchase]);
      }

      const storeStats: StorePriceStat[] = [...byStore.entries()]
        .map(([store, list]) => {
          const storeSpend = list.reduce((sum, p) => sum + p.amount, 0);
          const storeQty = list.reduce((sum, p) => sum + (p.quantity > 0 ? p.quantity : 1), 0);
          const newest = list[0]!;
          return {
            store,
            count: list.length,
            avgUnitPrice: storeQty > 0 ? storeSpend / storeQty : newest.amount,
            latestPrice: newest.amount,
            latestUnitPrice: groceryUnitPrice(newest),
            latestDate: newest.date,
          };
        })
        .sort((a, b) => a.avgUnitPrice - b.avgUnitPrice);

      let avgDaysBetweenBuys: number | null = null;
      if (entry.purchases.length >= 2) {
        const oldest = entry.purchases[entry.purchases.length - 1]!;
        const span = Math.max(1, dayDiff(oldest.date, latest.date));
        avgDaysBetweenBuys = Math.round(span / (entry.purchases.length - 1));
      }

      const displayName = latest.description;
      const category = classifyGroceryCategory(
        `${displayName} ${entry.englishDescription ?? ""}`,
        entry.categoryOverride,
      );

      return {
        key,
        sourceKey: entry.sourceKey,
        description: displayName,
        englishDescription: entry.englishDescription,
        unit: latest.unit,
        currency: entry.currency,
        category,
        purchases: entry.purchases,
        purchaseCount: entry.purchases.length,
        totalSpent,
        avgPrice,
        avgUnitPrice,
        latestPrice: latest.amount,
        latestUnitPrice: groceryUnitPrice(latest),
        lowestUnitPrice: Number.isFinite(lowestUnit) ? lowestUnit : latest.amount,
        highestUnitPrice: highestUnit,
        cheapestStore,
        storeStats,
        avgDaysBetweenBuys,
        daysSinceLastBuy: today ? Math.max(0, dayDiff(latest.date, today)) : null,
      };
    })
    .sort((a, b) => b.purchases[0]!.date.localeCompare(a.purchases[0]!.date) || a.description.localeCompare(b.description));
}

function isGroceryExpense(tx: TransactionDto): boolean {
  if (tx.type !== "expense") return false;
  if (/grocer|supermarket|lebensmittel/i.test(tx.category)) return true;
  if (tx.receiptData?.items.length) return true;
  return /\b(rewe|edeka|lidl|aldi|netto|penny|kaufland|alnatura|denns|tegut|globus)\b/i.test(tx.merchant);
}

/** Summarize weekly/monthly grocery spend, pacing against budget, stores, and category leaks. */
export function computeGrocerySpendSummary(
  transactions: TransactionDto[],
  products: GroceryProduct[],
  today: string,
  monthlyBudget: number | null,
  budgetWindow?: { month: string; spanMonths?: number | null } | null,
): GrocerySpendSummary {
  const groceryTxs = transactions.filter(isGroceryExpense);
  const thisWeek = weekBounds(today);
  const lastWeekStart = shiftIsoDate(thisWeek.start, -7);
  const lastWeekEnd = shiftIsoDate(thisWeek.end, -7);
  const thisMonth = monthBounds(today);
  const lastMonthEnd = shiftIsoDate(thisMonth.start, -1);
  const lastMonth = monthBounds(lastMonthEnd);

  const inRange = (start: string, end: string) =>
    roundMoney(groceryTxs.filter((tx) => tx.date >= start && tx.date <= end).reduce((sum, tx) => sum + tx.amount, 0));

  const thisWeekSpent = inRange(thisWeek.start, thisWeek.end);
  const lastWeekSpent = inRange(lastWeekStart, lastWeekEnd);
  const thisMonthTxs = groceryTxs.filter((tx) => tx.date >= thisMonth.start && tx.date <= thisMonth.end);
  const thisMonthSpent = roundMoney(thisMonthTxs.reduce((sum, tx) => sum + tx.amount, 0));
  const lastMonthSpent = inRange(lastMonth.start, lastMonth.end);
  const monthTrips = thisMonthTxs.length;
  const avgBasketSize = monthTrips > 0 ? roundMoney(thisMonthSpent / monthTrips) : 0;

  const thisMonthKey = budgetMonthKey(today);
  const spanMonths = Math.max(1, Math.min(12, Math.round(budgetWindow?.spanMonths ?? 1)));
  const spanStartKey = budgetWindow ? budgetMonthKey(budgetWindow.month) : thisMonthKey;
  const spanEndDate = monthBounds(`${addMonthsToKey(spanStartKey, spanMonths - 1)}-01`).end;
  const daysLeftInMonth = Math.max(1, dayDiff(today, spanMonths > 1 ? spanEndDate : thisMonth.end) + 1);

  let budgetedGrocerySpend = 0;
  for (const tx of groceryTxs) {
    for (let i = 0; i < spanMonths; i += 1) {
      budgetedGrocerySpend = roundMoney(
        budgetedGrocerySpend + expenseBudgetAllocationForMonth(tx, addMonthsToKey(spanStartKey, i)),
      );
    }
  }

  const budgetRemaining = monthlyBudget != null ? roundMoney(monthlyBudget - budgetedGrocerySpend) : null;
  const dailySafeSpend = budgetRemaining != null ? roundMoney(Math.max(0, budgetRemaining) / daysLeftInMonth) : null;

  const weeklyHistory: { weekStart: string; label: string; spent: number; trips: number }[] = [];
  for (let offset = 7; offset >= 0; offset -= 1) {
    const start = shiftIsoDate(thisWeek.start, -offset * 7);
    const end = shiftIsoDate(start, 6);
    const weekTxs = groceryTxs.filter((tx) => tx.date >= start && tx.date <= end);
    weeklyHistory.push({
      weekStart: start,
      label: `${start.slice(5, 7)}/${start.slice(8, 10)}`,
      spent: roundMoney(weekTxs.reduce((sum, tx) => sum + tx.amount, 0)),
      trips: weekTxs.length,
    });
  }

  const byStore = new Map<string, { spent: number; trips: number }>();
  for (const tx of groceryTxs) {
    const store = normalizeStoreName(tx.merchant);
    const current = byStore.get(store) ?? { spent: 0, trips: 0 };
    current.spent = roundMoney(current.spent + tx.amount);
    current.trips += 1;
    byStore.set(store, current);
  }
  const storeTotals = [...byStore.entries()]
    .map(([store, data]) => ({ store, ...data }))
    .sort((a, b) => b.spent - a.spent);

  const byCategory = new Map<GroceryCategory, { spent: number; count: number }>();
  for (const product of products) {
    const current = byCategory.get(product.category) ?? { spent: 0, count: 0 };
    current.spent = roundMoney(current.spent + product.totalSpent);
    current.count += product.purchaseCount;
    byCategory.set(product.category, current);
  }
  const categoryTotals = [...byCategory.entries()]
    .map(([category, data]) => ({ category, ...data }))
    .sort((a, b) => b.spent - a.spent);

  return {
    thisWeekSpent,
    lastWeekSpent,
    thisMonthSpent,
    lastMonthSpent,
    monthTrips,
    avgBasketSize,
    monthlyBudget,
    budgetRemaining,
    dailySafeSpend,
    daysLeftInMonth,
    weeklyHistory,
    storeTotals,
    categoryTotals,
    receiptCount: transactions.filter((tx) => tx.type === "expense" && Boolean(tx.receiptData?.items.length)).length,
  };
}

/** Estimate pre-trip shopping basket total using historical unit prices & store comparisons. */
export function estimateBasketByStore(
  basketItems: ShoppingBasketItem[],
  products: GroceryProduct[],
  defaultCurrency = "EUR",
): BasketEstimate {
  const unchecked = basketItems.filter((item) => !item.checked);
  const productByNorm = new Map<string, GroceryProduct[]>();
  for (const product of products) {
    const keys = new Set([
      normalizeGroceryName(product.description),
      product.englishDescription ? normalizeGroceryName(product.englishDescription) : "",
      product.sourceKey,
    ]);
    for (const key of keys) {
      if (!key) continue;
      productByNorm.set(key, [...(productByNorm.get(key) ?? []), product]);
    }
  }

  let estimatedTotal = 0;
  let mixedCheapestTotal = 0;
  let matchedCount = 0;
  let unmatchedCount = 0;
  const itemMatches: BasketEstimate["itemMatches"] = {};
  const storeScores = new Map<string, { total: number; coveredItems: number }>();

  for (const item of unchecked) {
    const qty = item.quantity > 0 ? item.quantity : 1;
    const candidates = productByNorm.get(item.normalizedName) ?? [];
    const matched = candidates[0];
    if (!matched) {
      const manual = item.estimatedPrice != null ? roundMoney(item.estimatedPrice * qty) : 0;
      estimatedTotal = roundMoney(estimatedTotal + manual);
      mixedCheapestTotal = roundMoney(mixedCheapestTotal + manual);
      if (item.estimatedPrice != null) matchedCount += 1;
      else unmatchedCount += 1;
      continue;
    }

    matchedCount += 1;
    const latestLine = roundMoney(matched.latestUnitPrice * qty);
    const cheapestLine = roundMoney(matched.lowestUnitPrice * qty);
    estimatedTotal = roundMoney(estimatedTotal + (item.estimatedPrice != null ? item.estimatedPrice * qty : latestLine));
    mixedCheapestTotal = roundMoney(mixedCheapestTotal + cheapestLine);

    itemMatches[item.id] = {
      estimatedUnitPrice: matched.lowestUnitPrice,
      estimatedLineTotal: cheapestLine,
      cheapestStore: matched.cheapestStore,
      latestStore: matched.purchases[0] ? normalizeStoreName(matched.purchases[0].merchant) : null,
      currency: matched.currency || defaultCurrency,
    };

    for (const stat of matched.storeStats) {
      const current = storeScores.get(stat.store) ?? { total: 0, coveredItems: 0 };
      current.total = roundMoney(current.total + stat.avgUnitPrice * qty);
      current.coveredItems += 1;
      storeScores.set(stat.store, current);
    }
  }

  const bestSingleStore = [...storeScores.entries()]
    .map(([store, info]) => ({ store, ...info }))
    .sort((a, b) => b.coveredItems - a.coveredItems || a.total - b.total)[0] ?? null;

  return {
    estimatedTotal,
    matchedCount,
    unmatchedCount,
    bestSingleStore,
    mixedCheapestTotal,
    potentialSavings: roundMoney(Math.max(0, estimatedTotal - mixedCheapestTotal)),
    itemMatches,
  };
}

/** Build a compact, token-efficient personal dataset summary to ground the AI Finance & Grocery Tutor. */
export function buildGroceryTutorContext(input: {
  currency: string;
  today: string;
  summary: GrocerySpendSummary;
  products: GroceryProduct[];
  pantry: PantryItem[];
  basket: ShoppingBasketItem[];
}) {
  const { summary, products, pantry, basket, currency, today } = input;
  const topBySpend = [...products]
    .sort((a, b) => b.totalSpent - a.totalSpent)
    .slice(0, 20)
    .map((p) => ({
      item: p.englishDescription && p.englishDescription !== p.description ? `${p.englishDescription} (${p.description})` : p.description,
      category: GROCERY_CATEGORY_LABELS[p.category],
      buys: p.purchaseCount,
      totalSpent: p.totalSpent,
      avgUnitPrice: roundMoney(p.avgUnitPrice),
      latestUnitPrice: roundMoney(p.latestUnitPrice),
      cheapestStore: p.cheapestStore,
      lowestUnitPrice: roundMoney(p.lowestUnitPrice),
      unit: p.unit ?? "pcs",
      avgDaysBetweenBuys: p.avgDaysBetweenBuys,
    }));

  const priceIncreases = [...products]
    .filter((p) => p.purchases.length >= 2)
    .map((p) => {
      const latest = groceryUnitPrice(p.purchases[0]!);
      const prev = groceryUnitPrice(p.purchases[1]!);
      return { item: p.englishDescription ?? p.description, delta: roundMoney(latest - prev), latest: roundMoney(latest), prev: roundMoney(prev) };
    })
    .filter((entry) => entry.delta > 0.05)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 10);

  return {
    today,
    currency,
    spending: {
      thisWeekSpent: summary.thisWeekSpent,
      lastWeekSpent: summary.lastWeekSpent,
      thisMonthSpent: summary.thisMonthSpent,
      lastMonthSpent: summary.lastMonthSpent,
      monthTrips: summary.monthTrips,
      avgBasketSize: summary.avgBasketSize,
      monthlyBudget: summary.monthlyBudget,
      budgetRemaining: summary.budgetRemaining,
      dailySafeSpend: summary.dailySafeSpend,
      weeklyHistory: summary.weeklyHistory,
      storeTotals: summary.storeTotals.slice(0, 8),
      categoryTotals: summary.categoryTotals.map((entry) => ({
        category: GROCERY_CATEGORY_LABELS[entry.category],
        spent: entry.spent,
        count: entry.count,
      })),
    },
    topItemsBySpend: topBySpend,
    recentPriceIncreases: priceIncreases,
    pantry: pantry.slice(0, 80).map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      status: item.status,
      category: GROCERY_CATEGORY_LABELS[item.category],
    })),
    shoppingBasket: basket.filter((b) => !b.checked).slice(0, 50).map((b) => ({
      name: b.name,
      quantity: b.quantity,
      unit: b.unit,
      preferredStore: b.preferredStore,
      estimatedPrice: b.estimatedPrice,
    })),
  };
}
