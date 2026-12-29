"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Languages,
  LoaderCircle,
  PiggyBank,
  Plus,
  ReceiptText,
  Recycle,
  Search,
  ShoppingBasket,
  Sparkles,
  Store,
  TrendingUp,
  UtensilsCrossed,
} from "lucide-react";
import Link from "next/link";
import { StatCard } from "@/components/dashboard-parts";
import { GroceryTutorTab } from "@/components/groceries/tutor-tab";
import { PantryBasketTab } from "@/components/groceries/pantry-basket-tab";
import { PageHeader } from "@/components/page-header";
import { receiptConfigKey, type ReceiptConfigDto } from "@/components/receipt-reader-card";
import { BulkReceiptDialog } from "@/components/splits/bulk-receipt-dialog";
import { useDateFormat } from "@/components/use-date-style";
import { useKhata } from "@/components/khata-provider";
import { useLanguage } from "@/components/use-language";
import { useMoneyFormat } from "@/components/use-money-format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requestJson } from "@/lib/api-client";
import { budgetCoversMonth, budgetMonthKey } from "@/lib/finance";
import { formatMoney } from "@/lib/format";
import {
  collectGroceryProducts,
  computeFoodChannelComparison,
  computeGrocerySpendSummary,
  computePfandBalance,
  GROCERY_CATEGORIES,
  GROCERY_CATEGORY_LABELS,
  groceryUnitLabel,
  groceryUnitPrice,
  normalizeStoreName,
  type GroceryAlias,
  type GroceryCategory,
  type GroceryProduct,
  type PantryItem,
  type ShoppingBasketItem,
} from "@/lib/grocery";
import { toast } from "@/lib/status";
import { cn } from "cn";

type WorkspaceData = {
  pantry: PantryItem[];
  basket: ShoppingBasketItem[];
  aliases: GroceryAlias[];
};

type FinanceBudgets = {
  budgets?: { id: string; category: string; month: string; amount: number; spanMonths?: number }[];
};

type SortMode = "recent" | "most-spent" | "most-frequent" | "price-jump" | "restock";

const SORT_LABELS: Record<SortMode, string> = {
  recent: "Sort: Recent",
  "most-spent": "Sort: Most spent",
  "most-frequent": "Sort: Most frequent",
  "price-jump": "Sort: Price jump",
  restock: "Sort: Restock due",
};

const CATEGORY_FILTER_ITEMS: Record<"all" | GroceryCategory, string> = {
  all: "All categories",
  ...GROCERY_CATEGORY_LABELS,
};

const TRANSLATION_CACHE_KEY = "khata.grocery-translations.en.v1";

export function GroceriesView() {
  const khata = useKhata();
  const translationKey = `${TRANSLATION_CACHE_KEY}:${khata.shares.book.self.id}`;
  const money = useMoneyFormat();
  const dates = useDateFormat();
  const { t } = useLanguage();
  const queryClient = useQueryClient();

  const { data: receiptConfig } = useQuery({
    queryKey: receiptConfigKey,
    queryFn: async () => (await requestJson<{ config: ReceiptConfigDto }>("/api/receipts/config")).config,
    staleTime: 60_000,
  });
  const { data: workspace } = useQuery({
    queryKey: ["grocery-workspace"],
    queryFn: async () => requestJson<WorkspaceData>("/api/groceries/workspace"),
  });
  const { data: finance } = useQuery({
    queryKey: ["finance"],
    queryFn: async () => requestJson<FinanceBudgets>("/api/finance"),
  });

  const [query, setQuery] = useState("");
  const [store, setStore] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | GroceryCategory>("all");
  const [sortMode, setSortMode] = useState<SortMode>("recent");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showEnglish, setShowEnglish] = useState(false);
  const [englishNames, setEnglishNames] = useState<Record<string, string>>({});
  const [translating, setTranslating] = useState(false);
  const [classifying, setClassifying] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const requestedTranslations = useRef(new Set<string>());

  const aliases = useMemo(() => workspace?.aliases ?? [], [workspace?.aliases]);
  const pantry = useMemo(() => workspace?.pantry ?? [], [workspace?.pantry]);
  const basket = useMemo(() => workspace?.basket ?? [], [workspace?.basket]);

  const products = useMemo(
    () =>
      collectGroceryProducts(khata.ledger.transactions, {
        aliases,
        sharedExpenses: khata.shares.book.expenses,
        selfPersonId: khata.shares.book.self.id,
        today: khata.today,
      }),
    [khata.ledger.transactions, aliases, khata.shares.book.expenses, khata.shares.book.self.id, khata.today],
  );

  const activeMonthKey = budgetMonthKey(khata.today);
  const groceryBudgetRow =
    (finance?.budgets ?? []).find((b) => budgetCoversMonth(b, activeMonthKey) && /grocer|lebensmittel/i.test(b.category)) ?? null;
  const groceryBudget = groceryBudgetRow?.amount ?? null;

  const summary = useMemo(
    () =>
      computeGrocerySpendSummary(
        khata.ledger.transactions,
        products,
        khata.today,
        groceryBudget,
        groceryBudgetRow ? { month: groceryBudgetRow.month, spanMonths: groceryBudgetRow.spanMonths } : null,
      ),
    [khata.ledger.transactions, products, khata.today, groceryBudget, groceryBudgetRow],
  );

  const pfandSummary = useMemo(
    () => computePfandBalance(khata.ledger.transactions, khata.shares.book.expenses),
    [khata.ledger.transactions, khata.shares.book.expenses],
  );

  const foodChannels = useMemo(
    () => computeFoodChannelComparison(khata.ledger.transactions, khata.today, 30),
    [khata.ledger.transactions, khata.today],
  );

  const dynamicStores = useMemo(() => {
    const counts = new Map<string, number>();
    for (const product of products) {
      for (const stat of product.storeStats) {
        counts.set(stat.store, (counts.get(stat.store) ?? 0) + stat.count);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name]) => name);
  }, [products]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const list = products.filter((product) => {
      const matchesText =
        !q ||
        `${product.description} ${englishNames[product.description] ?? ""} ${product.englishDescription ?? ""} ${product.purchases[0]?.merchant ?? ""}`
          .toLocaleLowerCase()
          .includes(q);
      const matchesStore =
        store === "all" || product.purchases.some((purchase) => normalizeStoreName(purchase.merchant) === store);
      const matchesCat = categoryFilter === "all" || product.category === categoryFilter;
      return matchesText && matchesStore && matchesCat;
    });

    return [...list].sort((a, b) => {
      if (sortMode === "most-spent") return b.totalSpent - a.totalSpent;
      if (sortMode === "most-frequent") return b.purchaseCount - a.purchaseCount || b.totalSpent - a.totalSpent;
      if (sortMode === "price-jump") {
        const deltaA = a.purchases[1] ? groceryUnitPrice(a.purchases[0]!) - groceryUnitPrice(a.purchases[1]!) : -999;
        const deltaB = b.purchases[1] ? groceryUnitPrice(b.purchases[0]!) - groceryUnitPrice(b.purchases[1]!) : -999;
        return deltaB - deltaA;
      }
      if (sortMode === "restock") {
        const score = (p: GroceryProduct) =>
          p.avgDaysBetweenBuys != null && p.daysSinceLastBuy != null
            ? p.daysSinceLastBuy / Math.max(1, p.avgDaysBetweenBuys)
            : -1;
        return score(b) - score(a);
      }
      return b.purchases[0]!.date.localeCompare(a.purchases[0]!.date) || a.description.localeCompare(b.description);
    });
  }, [products, query, englishNames, store, categoryFilter, sortMode]);

  useEffect(() => {
    if (!showEnglish || !products.length) return;
    const missing = [...new Set(products.map((product) => product.description))].filter((description) => {
      const product = products.find((entry) => entry.description === description);
      return !englishNames[description] && !product?.englishDescription && !requestedTranslations.current.has(description);
    });
    if (!missing.length) return;

    for (const description of missing) requestedTranslations.current.add(description);
    setTranslating(true);
    void (async () => {
      for (let index = 0; index < missing.length; index += 50) {
        const batch = missing.slice(index, index + 50);
        try {
          const result = await requestJson<{ translations: string[] }>("/api/groceries/translate", {
            method: "POST",
            json: { items: batch },
          });
          const translated = Object.fromEntries(batch.map((description, itemIndex) => [description, result.translations[itemIndex] ?? description]));
          let cached: Record<string, string> = {};
          try {
            const raw = window.localStorage.getItem(translationKey);
            cached = raw ? (JSON.parse(raw) as Record<string, string>) : {};
          } catch {
            // Keep translations in memory for this session.
          }
          try {
            window.localStorage.setItem(translationKey, JSON.stringify({ ...cached, ...englishNames, ...translated }));
          } catch {
            // Keep translations in memory for this session.
          }
          setEnglishNames((current) => ({ ...current, ...translated }));
        } catch (caught) {
          for (const description of batch) requestedTranslations.current.delete(description);
          toast.error(caught instanceof Error ? caught.message : t("Could not translate grocery names."));
          setTranslating(false);
          return;
        }
      }
      setTranslating(false);
    })();
  }, [showEnglish, products, englishNames, t, translationKey]);

  async function runWorkspaceAction(payload: unknown) {
    const next = await requestJson<WorkspaceData>("/api/groceries/workspace", {
      method: "POST",
      json: payload,
    });
    queryClient.setQueryData(["grocery-workspace"], next);
  }

  async function addProductToBasket(product: GroceryProduct) {
    try {
      await runWorkspaceAction({
        action: "addBasket",
        items: [
          {
            name: showEnglish && (englishNames[product.description] ?? product.englishDescription)
              ? (englishNames[product.description] ?? product.englishDescription)!
              : product.description,
            quantity: 1,
            unit: product.unit,
            estimatedPrice: product.lowestUnitPrice,
            preferredStore: product.cheapestStore,
            source: "manual",
          },
        ],
      });
      toast.success(`Added ${product.description} to basket.`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not add to basket.");
    }
  }

  async function autoClassifyItems() {
    if (!receiptConfig?.configured) {
      toast.error("Add an AI key in Settings → API & automation first.");
      return;
    }
    const candidates = products.filter((p) => p.category === "other");
    const targetList = (candidates.length > 0 ? candidates : products).slice(0, 60);
    if (targetList.length === 0) return;
    setClassifying(true);
    try {
      const res = await requestJson<{ classifiedCount: number; workspace: WorkspaceData }>("/api/groceries/classify", {
        method: "POST",
        json: {
          items: targetList.map((p) => ({
            sourceKey: p.sourceKey,
            name: p.englishDescription ? `${p.description} (${p.englishDescription})` : p.description,
          })),
        },
      });
      queryClient.setQueryData(["grocery-workspace"], res.workspace);
      toast.success(`Classified ${res.classifiedCount} grocery items into food categories.`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not auto-classify items.");
    } finally {
      setClassifying(false);
    }
  }

  const maxWeeklySpend = Math.max(1, ...summary.weeklyHistory.map((w) => w.spent));
  const activeWeeks = summary.weeklyHistory.filter((w) => w.spent > 0);
  const activeWeeklyAvg = activeWeeks.length > 0 ? activeWeeks.reduce((sum, w) => sum + w.spent, 0) / activeWeeks.length : 0;
  const totalTrips8w = summary.weeklyHistory.reduce((sum, w) => sum + w.trips, 0);
  const totalProductSpend = Math.max(0.01, summary.categoryTotals.reduce((sum, c) => sum + c.spent, 0));
  const uncategorizedCount = products.filter((p) => p.category === "other").length;
  const uncheckedBasketCount = basket.filter((b) => !b.checked).length;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Shopping"
        title="Groceries"
        description="Track weekly grocery spending, compare store prices, manage your pantry & pre-trip basket, and get budget coaching from your receipts."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setBulkOpen(true)}>
              <ReceiptText className="size-4" />
              Bulk import receipts
            </Button>
            <Button type="button" onClick={khata.openAdd}>
              <Plus className="size-4" />
              Add expense
            </Button>
          </div>
        }
      />

      <section className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4" aria-label="Grocery summary">
        <StatCard compact
          label="This week"
          icon={TrendingUp}
          tone={summary.lastWeekSpent > 0 && summary.thisWeekSpent > summary.lastWeekSpent ? "warning" : "brand"}
          value={money.money(summary.thisWeekSpent)}
          foot={`vs ${money.money(summary.lastWeekSpent)} last week`}
        />
        <StatCard compact
          label="This month"
          icon={ShoppingBasket}
          tone="brand"
          value={money.money(summary.thisMonthSpent)}
          foot={`${summary.monthTrips} ${summary.monthTrips === 1 ? "trip" : "trips"} · avg ${money.money(summary.avgBasketSize)}/trip`}
        />
        <StatCard compact
          label="Daily safe spend"
          icon={CalendarClock}
          tone={summary.budgetRemaining != null && summary.budgetRemaining < 0 ? "negative" : "credit"}
          value={summary.dailySafeSpend != null ? `${money.money(summary.dailySafeSpend)}/day` : "No budget"}
          foot={
            summary.monthlyBudget != null && summary.budgetRemaining != null
              ? summary.budgetRemaining >= 0
                ? `${money.money(summary.budgetRemaining)} left (${summary.daysLeftInMonth}d)`
                : `${money.money(Math.abs(summary.budgetRemaining))} over budget`
              : "Set a Groceries budget in Planning"
          }
        />
        <StatCard compact
          label="Catalog & receipts"
          icon={PiggyBank}
          tone="brand"
          value={`${products.length} items`}
          foot={`Across ${summary.receiptCount} itemized ${summary.receiptCount === 1 ? "receipt" : "receipts"}`}
        />
      </section>

      <Tabs defaultValue="prices" className="gap-4">
        <TabsList variant="line" className="grid h-auto! min-h-0! w-full grid-cols-3 gap-1 border-b border-border p-0 sm:flex sm:justify-start sm:gap-4">
          <TabsTrigger value="prices" className="h-auto min-h-11 whitespace-normal px-1 text-[12px] leading-tight after:bottom-0! sm:flex-none sm:text-[13px]">
            Prices &amp; comparisons
          </TabsTrigger>
          <TabsTrigger value="basket" className="h-auto min-h-11 whitespace-normal px-1 text-[12px] leading-tight after:bottom-0! sm:flex-none sm:text-[13px]">
            Basket &amp; pantry{uncheckedBasketCount > 0 ? ` (${uncheckedBasketCount})` : ""}
          </TabsTrigger>
          <TabsTrigger value="tutor" className="h-auto min-h-11 whitespace-normal px-1 text-[12px] leading-tight after:bottom-0! sm:flex-none sm:text-[13px]">
            Finance tutor
          </TabsTrigger>
        </TabsList>

        <TabsContent value="prices" className="space-y-4">
          {summary.receiptCount > 0 || summary.thisMonthSpent > 0 ? (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
              <Card className="flex flex-col justify-between gap-3 p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-display">Weekly grocery spend</h2>
                    <p className="text-[11px] text-muted-foreground">Last 8 weeks · personal &amp; grocery receipts</p>
                  </div>
                  <Link href="/finance" className="text-xs font-medium text-interactive hover:underline">
                    Budgets
                  </Link>
                </div>
                <div className="flex flex-1 items-end gap-2 pt-2">
                  {summary.weeklyHistory.map((week) => {
                    const heightPct = week.spent > 0 ? Math.max(8, Math.round((week.spent / maxWeeklySpend) * 100)) : 3;
                    return (
                      <div key={week.weekStart} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                        <span className="figure truncate text-[10px] text-muted-foreground">
                          {week.spent > 0 ? money.money(week.spent) : "—"}
                        </span>
                        <div className="flex h-36 w-full items-end sm:h-40">
                          <div
                            className={cn("w-full rounded-t-md transition-all", week.spent > 0 ? "bg-brand" : "bg-secondary")}
                            style={{ height: `${heightPct}%` }}
                            title={`${week.weekStart}: ${money.money(week.spent)} (${week.trips} trips)`}
                          />
                        </div>
                        <span className="text-[10px] text-muted-foreground">{week.label}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-[11px] text-muted-foreground">
                  <span>Active avg: <strong className="figure font-medium text-display">{money.money(activeWeeklyAvg)}/wk</strong></span>
                  <span>{totalTrips8w} {totalTrips8w === 1 ? "trip" : "trips"} in 8 weeks</span>
                </div>
              </Card>

              <Card className="flex flex-col gap-3 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-display">Where your grocery money goes</h2>
                    <p className="text-[11px] text-muted-foreground">Click a food category to inspect those items</p>
                  </div>
                  {receiptConfig?.configured && products.length > 0 ? (
                    <Button type="button" variant="outline" size="xs" disabled={classifying} onClick={() => void autoClassifyItems()}>
                      <Sparkles className="size-3" />
                      {classifying ? "Classifying…" : uncategorizedCount > 0 ? `Auto-classify (${uncategorizedCount})` : "Re-classify with AI"}
                    </Button>
                  ) : null}
                </div>
                <div className="grid gap-4 md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-muted-foreground">Food &amp; household breakdown</p>
                    <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                      {summary.categoryTotals.map((cat) => {
                        const pct = Math.round((cat.spent / totalProductSpend) * 100);
                        const active = categoryFilter === cat.category;
                        return (
                          <button
                            key={cat.category}
                            type="button"
                            onClick={() => setCategoryFilter(active ? "all" : cat.category)}
                            className={cn(
                              "block w-full rounded-lg border border-transparent px-2 py-1.5 text-left transition-colors hover:bg-secondary/60",
                              active && "border-brand/30 bg-brand/10",
                            )}
                          >
                            <div className="flex items-center justify-between gap-1.5 text-[11px]">
                              <span className="truncate font-medium text-display">{GROCERY_CATEGORY_LABELS[cat.category]}</span>
                              <span className="figure shrink-0 text-display">
                                {money.money(cat.spent)} <span className="text-[10px] text-muted-foreground">({pct}%)</span>
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-secondary">
                              <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(3, pct)}%` }} />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-muted-foreground">By store</p>
                    <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {summary.storeTotals.slice(0, 8).map((st) => (
                        <div key={st.store} className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate text-display">{st.store} ({st.trips})</span>
                          <span className="figure shrink-0 font-medium text-display">{money.money(st.spent)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          ) : null}

          {foodChannels.total > 0 || pfandSummary.receiptCount > 0 ? (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Card className="space-y-3 p-4 sm:p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold text-display">
                      <UtensilsCrossed className="size-4 text-brand-tint" />
                      Cooking vs Mensa vs eating out
                    </h2>
                    <p className="text-[11px] text-muted-foreground">Last 30 days · total food spend {money.money(foodChannels.total)}</p>
                  </div>
                </div>
                <div className="space-y-2.5">
                  {foodChannels.channels.map((channel) => {
                    const pct = Math.round(channel.share * 100);
                    const tone =
                      channel.id === "groceries"
                        ? "bg-credit"
                        : channel.id === "mensa"
                          ? "bg-brand"
                          : "bg-warning";
                    return (
                      <div key={channel.id} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-display">
                            {channel.label}
                            <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                              {channel.count} {channel.count === 1 ? "entry" : "entries"}
                              {channel.count > 0 ? ` · avg ${money.money(channel.avgPerTrip)}` : ""}
                            </span>
                          </span>
                          <span className="figure font-medium text-display">
                            {money.money(channel.spent)} <span className="text-[10px] text-muted-foreground">({pct}%)</span>
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                          <div className={cn("h-full rounded-full transition-all", tone)} style={{ width: `${Math.max(channel.spent > 0 ? 3 : 0, pct)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>

              <Card className="flex flex-col justify-between gap-3 p-4 sm:p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold text-display">
                      <Recycle className="size-4 text-credit" />
                      Pfand wallet
                    </h2>
                    <p className="text-[11px] text-muted-foreground">
                      Bottle &amp; can deposits tracked automatically from receipts
                    </p>
                  </div>
                  <Badge variant="outline" className="border-credit/30 bg-credit/10 text-[11px] text-credit">
                    {pfandSummary.receiptCount} {pfandSummary.receiptCount === 1 ? "receipt" : "receipts"}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <div className="min-w-0 rounded-lg border border-border/80 bg-secondary/35 p-2.5">
                    <p className="text-[10px] text-muted-foreground">Paid</p>
                    <p className="figure mt-0.5 wrap-anywhere text-sm font-semibold text-display">{money.money(pfandSummary.paid)}</p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-border/80 bg-secondary/35 p-2.5">
                    <p className="text-[10px] text-muted-foreground">Returned</p>
                    <p className="figure mt-0.5 wrap-anywhere text-sm font-semibold text-credit">{money.money(pfandSummary.returned)}</p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-credit/25 bg-credit/5 p-2.5">
                    <p className="text-[10px] text-muted-foreground">Still at home</p>
                    <p className="figure mt-0.5 wrap-anywhere text-sm font-semibold text-display">{money.money(pfandSummary.unreturned)}</p>
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {pfandSummary.unreturned > 0
                    ? `About ${Math.round(pfandSummary.unreturned / 0.25)} × 0.25 € bottles waiting to return at the Pfandautomat.`
                    : "Scan a receipt with Pfand or Leergut lines to track unreturned deposit cash."}
                </p>
              </Card>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Languages className="size-4 shrink-0 text-brand-tint" aria-hidden />
              <p className="text-xs leading-5 text-muted-foreground">{t("Translate German product names into English")}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={showEnglish}
              disabled={!receiptConfig?.configured}
              onClick={() => {
                if (!showEnglish) {
                  const savedReceiptNames = Object.fromEntries(
                    products
                      .filter((product) => product.englishDescription)
                      .map((product) => [product.description, product.englishDescription!]),
                  );
                  try {
                    const saved = window.localStorage.getItem(translationKey);
                    if (saved) {
                      setEnglishNames((current) => ({ ...savedReceiptNames, ...(JSON.parse(saved) as Record<string, string>), ...current }));
                    } else {
                      setEnglishNames((current) => ({ ...savedReceiptNames, ...current }));
                    }
                  } catch {
                    setEnglishNames((current) => ({ ...savedReceiptNames, ...current }));
                  }
                }
                setShowEnglish((current) => !current);
              }}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-display transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {translating ? <LoaderCircle className="size-3.5 animate-spin" /> : <Languages className="size-3.5" />}
              {t(showEnglish ? "English on" : "Show English")}
            </button>
          </div>
          {!receiptConfig?.configured ? (
            <p className="-mt-2 px-1 text-[11px] leading-5 text-muted-foreground">
              {t("Add an AI key to translate item names.")}{" "}
              <Link href="/settings" className="font-medium text-interactive underline underline-offset-2">
                {t("Open settings")}
              </Link>
            </p>
          ) : null}

          <Card className="gap-3 p-4 sm:p-5">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
              <label className="relative block w-full lg:max-w-sm">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("Find a grocery item")}
                  className="pl-9"
                  aria-label={t("Find a grocery item")}
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Select items={CATEGORY_FILTER_ITEMS} value={categoryFilter} onValueChange={(v) => v && setCategoryFilter(v as "all" | GroceryCategory)}>
                  <SelectTrigger size="sm" className="h-9 w-44 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All categories</SelectItem>
                    {GROCERY_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {GROCERY_CATEGORY_LABELS[cat]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select items={SORT_LABELS} value={sortMode} onValueChange={(v) => v && setSortMode(v as SortMode)}>
                  <SelectTrigger size="sm" className="h-9 w-40 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.entries(SORT_LABELS) as [SortMode, string][]).map(([mode, label]) => (
                      <SelectItem key={mode} value={mode}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {dynamicStores.length > 0 ? (
              <div className="flex max-w-full gap-1.5 overflow-x-auto overflow-y-hidden no-scrollbar pb-0.5" role="group" aria-label={t("Filter by store")}>
                {["all", ...dynamicStores].map((storeName) => (
                  <button
                    key={storeName}
                    type="button"
                    aria-pressed={store === storeName}
                    onClick={() => setStore(storeName)}
                    className={cn(
                      "h-8 shrink-0 rounded-lg border px-3 text-xs font-medium transition-colors",
                      store === storeName
                        ? "border-brand/25 bg-brand/10 text-brand-tint"
                        : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-display",
                    )}
                  >
                    {storeName === "all" ? t("All stores") : storeName}
                  </button>
                ))}
              </div>
            ) : null}

            {products.length === 0 ? (
              <div className="mx-auto flex max-w-md flex-col items-center py-14 text-center">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-brand/10 text-brand-tint">
                  <ShoppingBasket className="size-6" />
                </span>
                <h2 className="mt-4 text-base font-semibold text-display">{t("No grocery items yet")}</h2>
                <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
                  {t("Scan or enter an itemized grocery receipt when you record an expense. Your items will show up here with their price history.")}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Button type="button" variant="outline" onClick={() => setBulkOpen(true)}>
                    Bulk import receipts
                  </Button>
                  <button
                    type="button"
                    onClick={khata.openAdd}
                    className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-brand-foreground hover:bg-brand/90"
                  >
                    {t("Add an expense")}
                  </button>
                </div>
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm font-medium text-display">{t("No items match this search")}</p>
                <p className="mt-1 text-xs text-muted-foreground">{t("Try another name or store.")}</p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {filtered.map((product) => (
                  <GroceryRow
                    key={product.key}
                    product={product}
                    expanded={expanded === product.key}
                    onToggle={() => setExpanded((current) => (current === product.key ? null : product.key))}
                    onAddToBasket={() => void addProductToBasket(product)}
                    onSaveAlias={async (canonicalName, category) => {
                      await runWorkspaceAction({
                        action: "upsertAliases",
                        entries: [{ sourceKey: product.sourceKey, canonicalName, category }],
                      });
                      toast.success(`Merged "${product.description}" under "${canonicalName}".`);
                    }}
                    locale={money.locale}
                    dateLabel={(date) => dates.entry(date)}
                    translate={t}
                    englishName={englishNames[product.description] ?? product.englishDescription ?? null}
                    showEnglish={showEnglish}
                  />
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="basket">
          <PantryBasketTab
            pantry={pantry}
            basket={basket}
            products={products}
            transactions={khata.ledger.transactions}
            budgetRemaining={summary.budgetRemaining}
            hasAiKey={Boolean(receiptConfig?.configured)}
            onWorkspaceAction={runWorkspaceAction}
            onWorkspaceReplaced={(next) =>
              queryClient.setQueryData(["grocery-workspace"], { ...next, aliases })
            }
          />
        </TabsContent>

        <TabsContent value="tutor">
          <GroceryTutorTab
            providers={receiptConfig?.accounts.filter((account) => account.enabled) ?? []}
            hasAiKey={Boolean(receiptConfig?.configured)}
            receiptCount={summary.receiptCount}
            productCount={products.length}
            onAddSuggestionsToBasket={async (items) => {
              await runWorkspaceAction({
                action: "addBasket",
                items: items.map((item) => ({
                  name: item.name,
                  quantity: item.quantity,
                  unit: item.unit,
                  estimatedPrice: item.estimatedPrice,
                  preferredStore: item.preferredStore,
                  source: "ai",
                  note: item.reason,
                })),
              });
            }}
          />
        </TabsContent>
      </Tabs>

      <BulkReceiptDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        today={khata.today}
        accounts={khata.ledger.accounts}
        categories={khata.ledger.categories}
        transactions={khata.ledger.transactions}
        onSaveTransaction={khata.ledger.saveTransaction}
      />
    </div>
  );
}

function GroceryRow({
  product,
  expanded,
  onToggle,
  onAddToBasket,
  onSaveAlias,
  locale,
  dateLabel,
  translate,
  englishName,
  showEnglish,
}: {
  product: GroceryProduct;
  expanded: boolean;
  onToggle: () => void;
  onAddToBasket: () => void;
  onSaveAlias: (canonicalName: string, category: GroceryCategory) => Promise<void>;
  locale: string;
  dateLabel: (date: string) => string;
  translate: (text: string) => string;
  englishName: string | null;
  showEnglish: boolean;
}) {
  const [aliasName, setAliasName] = useState(product.description);
  const [aliasCategory, setAliasCategory] = useState<GroceryCategory>(product.category);
  const [savingAlias, setSavingAlias] = useState(false);

  const latest = product.purchases[0]!;
  const previous = product.purchases[1];
  const latestUnitPrice = groceryUnitPrice(latest);
  const previousUnitPrice = previous ? groceryUnitPrice(previous) : null;
  const priceChange = previousUnitPrice === null ? null : latestUnitPrice - previousUnitPrice;
  const priceUnit = groceryUnitLabel(latest);
  const restockDue =
    product.avgDaysBetweenBuys != null &&
    product.daysSinceLastBuy != null &&
    product.daysSinceLastBuy >= product.avgDaysBetweenBuys;

  return (
    <div className="py-3 first:pt-1 last:pb-1">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
          <ShoppingBasket className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate text-sm font-medium text-display">
              {showEnglish && englishName ? englishName : product.description}
            </p>
            <Badge variant="outline" className="h-4 px-1.5 text-[10px] text-muted-foreground">
              {GROCERY_CATEGORY_LABELS[product.category]}
            </Badge>
            {restockDue ? (
              <Badge variant="outline" className="h-4 border-warning/30 bg-warning/10 px-1.5 text-[10px] text-warning">
                Restock due
              </Badge>
            ) : null}
          </div>
          {showEnglish && englishName && englishName !== product.description ? (
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{product.description}</p>
          ) : null}
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted-foreground">
            <Store className="size-3" aria-hidden />
            <span>{latest.merchant || translate("Store not recorded")}</span>
            <span aria-hidden>·</span>
            <span>{dateLabel(latest.date)}</span>
            <span aria-hidden>·</span>
            <span>avg {formatMoney(product.avgUnitPrice, { currency: product.currency, locale })}{priceUnit ? `/${translate(priceUnit)}` : ""}</span>
            {product.purchaseCount > 1 ? (
              <>
                <span aria-hidden>·</span>
                <span>{product.purchaseCount}× ({formatMoney(product.totalSpent, { currency: product.currency, locale })})</span>
              </>
            ) : null}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-semibold tabular-nums text-display">
            {formatMoney(latest.amount, { currency: latest.currency, locale })}
          </p>
          {product.latestNormalizedPrice != null && product.normalizedUnit ? (
            <p className="mt-0.5 text-[11px] font-medium tabular-nums text-brand-tint">
              {formatMoney(product.latestNormalizedPrice, { currency: latest.currency, locale })} / {product.normalizedUnit}
            </p>
          ) : priceUnit ? (
            <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
              {formatMoney(latestUnitPrice, { currency: latest.currency, locale })} / {translate(priceUnit)}
            </p>
          ) : null}
        </div>
        <Button type="button" variant="outline" size="xs" className="shrink-0" onClick={onAddToBasket}>
          + Basket
        </Button>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-label={`${expanded ? translate("Hide") : translate("Show")} ${translate("price history for")} ${product.description}`}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-display focus-visible:outline-2 focus-visible:outline-ring"
        >
          {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
      </div>

      <div className="mt-2 ml-[52px] flex flex-wrap items-center gap-2">
        {priceChange !== null && previous ? (
          <Badge
            variant="outline"
            className={cn(
              "h-5 px-1.5 text-[10px] tabular-nums",
              priceChange > 0.005
                ? "border-destructive/20 bg-destructive/5 text-destructive"
                : priceChange < -0.005
                  ? "border-credit/20 bg-credit/5 text-credit"
                  : "text-muted-foreground",
            )}
          >
            {priceChange > 0.005 ? "↑ " : priceChange < -0.005 ? "↓ " : "="}
            {formatMoney(Math.abs(priceChange), { currency: latest.currency, locale })}
          </Badge>
        ) : null}
        {product.cheapestStore && product.storeStats.length > 1 ? (
          <Badge variant="outline" className="h-5 border-credit/25 bg-credit/5 px-1.5 text-[10px] text-credit">
            Cheapest: {product.cheapestStore} (
            {product.lowestNormalizedPrice != null && product.normalizedUnit
              ? `${formatMoney(product.lowestNormalizedPrice, { currency: product.currency, locale })}/${product.normalizedUnit}`
              : `${formatMoney(product.lowestUnitPrice, { currency: product.currency, locale })}${priceUnit ? `/${translate(priceUnit)}` : ""}`}
            )
          </Badge>
        ) : null}
      </div>

      {expanded ? (
        <div className="mt-3 ml-[52px] space-y-3">
          {product.storeStats.length > 1 ? (
            <div className="rounded-lg border border-border bg-secondary/25 p-2.5 text-xs">
              <p className="mb-1.5 text-[11px] font-semibold text-display">Store comparison</p>
              <div className="grid gap-1">
                {product.storeStats.map((stat, idx) => (
                  <div key={stat.store} className="flex items-center justify-between gap-2">
                    <span className={cn(idx === 0 ? "font-medium text-credit" : "text-foreground")}>
                      {stat.store} ({stat.count}×)
                    </span>
                    <span className="figure text-muted-foreground">
                      {stat.avgNormalizedPrice != null && product.normalizedUnit ? (
                        <>
                          <strong className="font-medium text-display">
                            {formatMoney(stat.avgNormalizedPrice, { currency: product.currency, locale })}/{product.normalizedUnit}
                          </strong>
                          {" · "}
                        </>
                      ) : null}
                      avg {formatMoney(stat.avgUnitPrice, { currency: product.currency, locale })}
                      {priceUnit ? `/${translate(priceUnit)}` : ""} · last {formatMoney(stat.latestUnitPrice, { currency: product.currency, locale })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="space-y-0 rounded-lg border border-border bg-secondary/35 px-3">
            {product.purchases.map((purchase, index) => {
              const unit = groceryUnitLabel(purchase);
              return (
                <div key={`${purchase.transactionId}-${index}`} className="flex items-center gap-3 border-b border-border/70 py-2 last:border-0">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-display">
                      {purchase.merchant || translate("Store not recorded")}
                      {purchase.fromSplit ? " · Split" : ""}
                    </p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {dateLabel(purchase.date)}
                      {purchase.quantity !== 1 ? ` · ${new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(purchase.quantity)} ${translate(unit ?? "pcs")}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-medium tabular-nums text-display">
                      {formatMoney(purchase.amount, { currency: purchase.currency, locale })}
                    </p>
                    {unit ? (
                      <p className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">
                        {formatMoney(groceryUnitPrice(purchase), { currency: purchase.currency, locale })} / {translate(unit)}
                      </p>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!aliasName.trim()) return;
              setSavingAlias(true);
              void onSaveAlias(aliasName.trim(), aliasCategory).finally(() => setSavingAlias(false));
            }}
            className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-card p-2 text-xs"
          >
            <Input
              aria-label="Canonical product name"
              value={aliasName}
              onChange={(e) => setAliasName(e.target.value)}
              placeholder="Merge under name (e.g. Oat Milk)"
              className="h-8 min-w-0 flex-1 text-xs"
            />
            <Select items={GROCERY_CATEGORY_LABELS} value={aliasCategory} onValueChange={(v) => v && setAliasCategory(v as GroceryCategory)}>
              <SelectTrigger size="sm" className="h-8 w-40 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GROCERY_CATEGORIES.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {GROCERY_CATEGORY_LABELS[cat]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="submit" variant="outline" size="xs" disabled={savingAlias || !aliasName.trim()}>
              {savingAlias ? "Saving…" : "Merge / save label"}
            </Button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
