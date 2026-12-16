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
  rawDescription?: string;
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
  avgNormalizedPrice: number | null;
  normalizedUnit: "kg" | "L" | null;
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
  normalizedUnit: "kg" | "L" | null;
  latestNormalizedPrice: number | null;
  avgNormalizedPrice: number | null;
  lowestNormalizedPrice: number | null;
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
      rawDescription: description,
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
      let normalizedUnit: "kg" | "L" | null = null;
      let normalizedSpend = 0;
      let normalizedQty = 0;
      let lowestNormalized = Number.POSITIVE_INFINITY;
      let cheapestNormalizedStore: string | null = null;

      for (const purchase of entry.purchases) {
        const unitPrice = groceryUnitPrice(purchase);
        const store = normalizeStoreName(purchase.merchant);
        if (unitPrice < lowestUnit) {
          lowestUnit = unitPrice;
          cheapestStore = store;
        }
        if (unitPrice > highestUnit) highestUnit = unitPrice;
        const measure = extractNormalizedMeasure(purchase.rawDescription ?? purchase.description, purchase.quantity, purchase.unit);
        if (measure && (!normalizedUnit || normalizedUnit === measure.baseUnit)) {
          normalizedUnit = measure.baseUnit;
          normalizedSpend += purchase.amount;
          normalizedQty += measure.baseQty;
          const normPrice = purchase.amount / measure.baseQty;
          if (normPrice < lowestNormalized) {
            lowestNormalized = normPrice;
            cheapestNormalizedStore = store;
          }
        }
        byStore.set(store, [...(byStore.get(store) ?? []), purchase]);
      }

      const storeStats: StorePriceStat[] = [...byStore.entries()]
        .map(([store, list]) => {
          const storeSpend = list.reduce((sum, p) => sum + p.amount, 0);
          const storeQty = list.reduce((sum, p) => sum + (p.quantity > 0 ? p.quantity : 1), 0);
          const newest = list[0]!;
          let sNormSpend = 0;
          let sNormQty = 0;
          let sNormUnit: "kg" | "L" | null = null;
          for (const p of list) {
            const m = extractNormalizedMeasure(p.rawDescription ?? p.description, p.quantity, p.unit);
            if (m && (!sNormUnit || sNormUnit === m.baseUnit)) {
              sNormUnit = m.baseUnit;
              sNormSpend += p.amount;
              sNormQty += m.baseQty;
            }
          }
          return {
            store,
            count: list.length,
            avgUnitPrice: storeQty > 0 ? storeSpend / storeQty : newest.amount,
            latestPrice: newest.amount,
            latestUnitPrice: groceryUnitPrice(newest),
            latestDate: newest.date,
            avgNormalizedPrice: sNormQty > 0 ? roundMoney(sNormSpend / sNormQty) : null,
            normalizedUnit: sNormQty > 0 ? sNormUnit : null,
          };
        })
        .sort((a, b) => {
          if (a.avgNormalizedPrice != null && b.avgNormalizedPrice != null && a.normalizedUnit === b.normalizedUnit) {
            return a.avgNormalizedPrice - b.avgNormalizedPrice;
          }
          return a.avgUnitPrice - b.avgUnitPrice;
        });

      const latestMeasure = extractNormalizedMeasure(latest.rawDescription ?? latest.description, latest.quantity, latest.unit);
      const latestNormalizedPrice =
        latestMeasure && (!normalizedUnit || latestMeasure.baseUnit === normalizedUnit)
          ? roundMoney(latest.amount / latestMeasure.baseQty)
          : null;
      const avgNormalizedPrice = normalizedQty > 0 ? roundMoney(normalizedSpend / normalizedQty) : null;
      const lowestNormalizedPrice = Number.isFinite(lowestNormalized) ? roundMoney(lowestNormalized) : null;
      if (cheapestNormalizedStore && storeStats.every((s) => s.avgNormalizedPrice != null)) {
        cheapestStore = cheapestNormalizedStore;
      }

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
        normalizedUnit,
        latestNormalizedPrice,
        avgNormalizedPrice,
        lowestNormalizedPrice,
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

/**
 * Extract a standardized base weight (kg) or volume (L) from a grocery line's unit, quantity,
 * or German/English description (e.g. "500g", "1,5L", "6x1.5L", "2x250ml") for €/kg & €/L comparisons.
 */
export function extractNormalizedMeasure(
  description: string,
  quantity = 1,
  unit?: string | null,
): { baseQty: number; baseUnit: "kg" | "L" } | null {
  const qty = quantity > 0 ? quantity : 1;
  const cleanUnit = (unit ?? "").trim().toLowerCase();
  if (cleanUnit === "kg") return { baseQty: qty, baseUnit: "kg" };
  if (cleanUnit === "g") return { baseQty: qty / 1000, baseUnit: "kg" };
  if (cleanUnit === "l" || cleanUnit === "liter" || cleanUnit === "litre") return { baseQty: qty, baseUnit: "L" };
  if (cleanUnit === "ml") return { baseQty: qty / 1000, baseUnit: "L" };
  if (cleanUnit === "cl") return { baseQty: qty / 100, baseUnit: "L" };

  // Multipacks first: "6x1,5L", "6 x 0.5 l", "2x500g"
  const multi = description.match(/(?:^|\b)(\d+)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)\b/i);
  if (multi) {
    const count = Number(multi[1]);
    const size = Number(multi[2]!.replace(",", "."));
    const u = multi[3]!.toLowerCase();
    if (count > 0 && size > 0) {
      const total = count * size * qty;
      if (u === "kg") return { baseQty: total, baseUnit: "kg" };
      if (u === "g") return { baseQty: total / 1000, baseUnit: "kg" };
      if (u === "l") return { baseQty: total, baseUnit: "L" };
      if (u === "ml") return { baseQty: total / 1000, baseUnit: "L" };
      if (u === "cl") return { baseQty: total / 100, baseUnit: "L" };
    }
  }

  // Single pack size in description: "500g", "1,5L", "250 ml", "1kg"
  const single = description.match(/(?:^|\b)(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)\b/i);
  if (single) {
    const size = Number(single[1]!.replace(",", "."));
    const u = single[2]!.toLowerCase();
    if (size > 0) {
      const total = size * qty;
      if (u === "kg") return { baseQty: total, baseUnit: "kg" };
      if (u === "g") return { baseQty: total / 1000, baseUnit: "kg" };
      if (u === "l") return { baseQty: total, baseUnit: "L" };
      if (u === "ml") return { baseQty: total / 1000, baseUnit: "L" };
      if (u === "cl") return { baseQty: total / 100, baseUnit: "L" };
    }
  }
  return null;
}

export type PfandSummary = {
  paid: number;
  returned: number;
  unreturned: number;
  receiptCount: number;
};

const PFAND_RE = /pfand|leergut|einwegpfand|mehrwegpfand/i;

/** Automatically track refundable bottle/can Pfand paid vs Leergut returned across all receipts. */
export function computePfandBalance(
  transactions: readonly TransactionDto[],
  sharedExpenses: readonly ShareBook["expenses"][number][] = [],
): PfandSummary {
  let paid = 0;
  let returned = 0;
  const receipts = new Set<string>();

  for (const tx of transactions) {
    if (!tx.receiptData?.items?.length) continue;
    for (const item of tx.receiptData.items) {
      if (!PFAND_RE.test(item.description)) continue;
      receipts.add(tx.id);
      if (item.amount > 0) paid = roundMoney(paid + item.amount);
      else if (item.amount < 0) returned = roundMoney(returned + Math.abs(item.amount));
    }
  }
  for (const expense of sharedExpenses) {
    if (!expense.items?.length) continue;
    for (const item of expense.items) {
      if (!PFAND_RE.test(item.description)) continue;
      receipts.add(`split:${expense.id}`);
      if (item.amount > 0) paid = roundMoney(paid + item.amount);
      else if (item.amount < 0) returned = roundMoney(returned + Math.abs(item.amount));
    }
  }

  return {
    paid,
    returned,
    unreturned: Math.max(0, roundMoney(paid - returned)),
    receiptCount: receipts.size,
  };
}

export type FoodChannelRow = {
  id: "groceries" | "mensa" | "eating_out";
  label: string;
  spent: number;
  count: number;
  avgPerTrip: number;
  share: number;
};

const MENSA_RE = /\b(mensa|thoska|studierendenwerk|cafeteria|mensacard)\b/i;
const GROCERY_STORE_RE = /\b(netto|kaufland|aldi|lidl|rewe|edeka|penny|norma|alnatura|tegut|globus|go asia|dookan|asia markt|supermarkt)\b/i;
const EATING_OUT_RE = /\b(lieferando|wolt|uber eats|döner|doner|pizza|burger|mcdonald|kfc|subway|cafe|café|coffee|bäckerei|backerei|restaurant|imbiss|bakery)\b/i;

/** Compare cooking (groceries) vs Mensa/campus vs eating out / delivery over the last 30 days. */
export function computeFoodChannelComparison(
  transactions: readonly TransactionDto[],
  today: string,
  days = 30,
): { total: number; channels: FoodChannelRow[] } {
  const [y, m, d] = today.slice(0, 10).split("-").map(Number);
  const cutoffDate = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) - (days - 1))).toISOString().slice(0, 10);

  const buckets = {
    groceries: { spent: 0, count: 0 },
    mensa: { spent: 0, count: 0 },
    eating_out: { spent: 0, count: 0 },
  };

  for (const tx of transactions) {
    if (tx.type !== "expense") continue;
    if (tx.date < cutoffDate || tx.date > today) continue;
    const text = `${tx.merchant} ${tx.note} ${tx.category}`;
    if (MENSA_RE.test(text)) {
      buckets.mensa.spent = roundMoney(buckets.mensa.spent + tx.amount);
      buckets.mensa.count += 1;
    } else if (/grocer|lebensmittel/i.test(tx.category) || GROCERY_STORE_RE.test(tx.merchant) || (tx.receiptData?.items?.length ?? 0) > 0) {
      buckets.groceries.spent = roundMoney(buckets.groceries.spent + tx.amount);
      buckets.groceries.count += 1;
    } else if (/food|dining|restaurant|coffee|cafe|eat/i.test(tx.category) || EATING_OUT_RE.test(text)) {
      buckets.eating_out.spent = roundMoney(buckets.eating_out.spent + tx.amount);
      buckets.eating_out.count += 1;
    }
  }

  const total = roundMoney(buckets.groceries.spent + buckets.mensa.spent + buckets.eating_out.spent);
  const makeRow = (id: FoodChannelRow["id"], label: string, b: { spent: number; count: number }): FoodChannelRow => ({
    id,
    label,
    spent: b.spent,
    count: b.count,
    avgPerTrip: b.count > 0 ? roundMoney(b.spent / b.count) : 0,
    share: total > 0 ? b.spent / total : 0,
  });

  return {
    total,
    channels: [
      makeRow("groceries", "Cooking & groceries", buckets.groceries),
      makeRow("mensa", "Mensa & campus", buckets.mensa),
      makeRow("eating_out", "Eating out & delivery", buckets.eating_out),
    ],
  };
}
