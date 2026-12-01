"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Languages, LoaderCircle, Search, ShoppingBasket, Store } from "lucide-react";
import Link from "next/link";
import { useDateFormat } from "@/components/use-date-style";
import { useKhata } from "@/components/khata-provider";
import { useLanguage } from "@/components/use-language";
import { useMoneyFormat } from "@/components/use-money-format";
import { receiptConfigKey, type ReceiptConfigDto } from "@/components/receipt-reader-card";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";
import { collectGroceryProducts, groceryUnitLabel, groceryUnitPrice, type GroceryProduct } from "@/lib/grocery";
import { formatMoney } from "@/lib/format";
import { requestJson } from "@/lib/api-client";
import { toast } from "@/lib/status";
import { cn } from "cn";

type StoreFilter = "all" | "netto" | "kaufland" | "other";
const TRANSLATION_CACHE_KEY = "khata.grocery-translations.en.v1";

function purchaseStore(merchant: string): Exclude<StoreFilter, "all"> {
  if (/netto/i.test(merchant)) return "netto";
  if (/kaufland/i.test(merchant)) return "kaufland";
  return "other";
}

function productMatchesStore(product: GroceryProduct, store: StoreFilter) {
  return store === "all" || product.purchases.some((purchase) => purchaseStore(purchase.merchant) === store);
}

export function GroceriesView() {
  const khata = useKhata();
  const money = useMoneyFormat();
  const dates = useDateFormat();
  const { t } = useLanguage();
  const { data: receiptConfig } = useQuery({
    queryKey: receiptConfigKey,
    queryFn: async () => (await requestJson<{ config: ReceiptConfigDto }>("/api/receipts/config")).config,
    staleTime: 60_000,
  });
  const [query, setQuery] = useState("");
  const [store, setStore] = useState<StoreFilter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showEnglish, setShowEnglish] = useState(false);
  const [englishNames, setEnglishNames] = useState<Record<string, string>>({});
  const [translating, setTranslating] = useState(false);
  const requestedTranslations = useRef(new Set<string>());

  const products = useMemo(() => collectGroceryProducts(khata.ledger.transactions), [khata.ledger.transactions]);
  const receipts = khata.ledger.transactions.filter((transaction) => transaction.type === "expense" && transaction.receiptData);
  const filtered = products.filter((product) => {
    const matchesText = !query.trim() || `${product.description} ${englishNames[product.description] ?? ""} ${product.purchases[0]?.merchant ?? ""}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
    return matchesText && productMatchesStore(product, store);
  });
  const filters: { id: StoreFilter; label: string }[] = [
    { id: "all", label: "All stores" },
    { id: "netto", label: "Netto" },
    { id: "kaufland", label: "Kaufland" },
    { id: "other", label: "Other" },
  ];

  useEffect(() => {
    if (!showEnglish || !products.length) return;
    const missing = [...new Set(products.map((product) => product.description))]
      .filter((description) => {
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
            const raw = window.localStorage.getItem(TRANSLATION_CACHE_KEY);
            cached = raw ? JSON.parse(raw) as Record<string, string> : {};
          } catch {
            // Keep translations in memory for this session.
          }
          try {
            window.localStorage.setItem(TRANSLATION_CACHE_KEY, JSON.stringify({ ...cached, ...englishNames, ...translated }));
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
  }, [showEnglish, products, englishNames, t]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Shopping"
        title="Groceries"
        description="Your grocery shelf is built from the itemized receipts you have recorded. Check recent prices and where you last bought each item."
        aside={
          <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
            <ShoppingBasket className="size-4 text-brand-tint" aria-hidden />
            <span><strong className="font-semibold text-display">{products.length}</strong> {t("items tracked")}</span>
          </div>
        }
      />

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
              const savedReceiptNames = Object.fromEntries(products
                .filter((product) => product.englishDescription)
                .map((product) => [product.description, product.englishDescription!]));
              try {
                const saved = window.localStorage.getItem(TRANSLATION_CACHE_KEY);
                if (saved) {
                  setEnglishNames((current) => ({ ...savedReceiptNames, ...(JSON.parse(saved) as Record<string, string>), ...current }));
                } else {
                  setEnglishNames((current) => ({ ...savedReceiptNames, ...current }));
                }
              } catch {
                // Translation caching is optional when browser storage is unavailable.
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
        <p className="-mt-3 px-1 text-[11px] leading-5 text-muted-foreground">
          {t("Add an AI key to translate item names.")} <Link href="/settings" className="font-medium text-interactive underline underline-offset-2">{t("Open settings")}</Link>
        </p>
      ) : null}

      <Card className="gap-0 p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <label className="relative block w-full lg:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Find a grocery item")} className="pl-9" aria-label={t("Find a grocery item")} />
          </label>
          <div className="flex max-w-full gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label={t("Filter by store")}>
            {filters.map((filter) => (
              <button
                key={filter.id}
                type="button"
                aria-pressed={store === filter.id}
                onClick={() => setStore(filter.id)}
                className={cn(
                  "h-9 shrink-0 rounded-lg border px-3 text-xs font-medium transition-colors",
                  store === filter.id ? "border-brand/25 bg-brand/10 text-brand-tint" : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-display",
                )}
              >
                {t(filter.label)}
              </button>
            ))}
          </div>
        </div>

        {products.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center py-14 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-brand/10 text-brand-tint"><ShoppingBasket className="size-6" /></span>
            <h2 className="mt-4 text-base font-semibold text-display">{t("No grocery items yet")}</h2>
            <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{t("Scan or enter an itemized grocery receipt when you record an expense. Your items will show up here with their price history.")}</p>
            <button type="button" onClick={khata.openAdd} className="mt-4 rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-brand-foreground hover:bg-brand/90">{t("Add an expense")}</button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-display">{t("No items match this search")}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t("Try another name or store.")}</p>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-border">
            {filtered.map((product) => (
              <GroceryRow
                key={product.key}
                product={product}
                expanded={expanded === product.key}
                onToggle={() => setExpanded((current) => current === product.key ? null : product.key)}
                locale={money.locale}
                dateLabel={(date) => dates.entry(date)}
                translate={t}
                englishName={englishNames[product.description] ?? null}
                showEnglish={showEnglish}
              />
            ))}
          </div>
        )}
      </Card>

      {products.length > 0 ? (
        <p className="px-1 text-[11px] leading-5 text-muted-foreground">
          {t("Based on")} {receipts.length} {t(receipts.length === 1 ? "itemized receipt" : "itemized receipts")} · {filtered.length} {t("of")} {products.length} {t("items")}
        </p>
      ) : null}
    </div>
  );
}

function GroceryRow({
  product,
  expanded,
  onToggle,
  locale,
  dateLabel,
  translate,
  englishName,
  showEnglish,
}: {
  product: GroceryProduct;
  expanded: boolean;
  onToggle: () => void;
  locale: string;
  dateLabel: (date: string) => string;
  translate: (text: string) => string;
  englishName: string | null;
  showEnglish: boolean;
}) {
  const latest = product.purchases[0]!;
  const previous = product.purchases[1];
  const latestUnitPrice = groceryUnitPrice(latest);
  const previousUnitPrice = previous ? groceryUnitPrice(previous) : null;
  const priceChange = previousUnitPrice === null ? null : latestUnitPrice - previousUnitPrice;
  const priceUnit = groceryUnitLabel(latest);

  return (
    <div className="py-3 first:pt-1 last:pb-1">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-muted-foreground"><ShoppingBasket className="size-4" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-display">{showEnglish && englishName ? englishName : product.description}</p>
          {showEnglish && englishName && englishName !== product.description ? <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{product.description}</p> : null}
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted-foreground">
            <Store className="size-3" aria-hidden />
            <span>{latest.merchant || translate("Store not recorded")}</span>
            <span aria-hidden>·</span>
            <span>{dateLabel(latest.date)}</span>
            {product.purchases.length > 1 ? <><span aria-hidden>·</span><span>{product.purchases.length} {translate("buys")}</span></> : null}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-semibold tabular-nums text-display">{formatMoney(latest.amount, { currency: latest.currency, locale })}</p>
          {priceUnit ? (
            <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
              {formatMoney(latestUnitPrice, { currency: latest.currency, locale })} / {translate(priceUnit)}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-label={`${expanded ? translate("Hide") : translate("Show")} ${translate("price history for")} ${product.description}`}
          className="ml-1 flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-display focus-visible:outline-2 focus-visible:outline-ring"
        >
          {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
      </div>

      {priceChange !== null && previous ? (
        <div className="mt-2 ml-[52px] flex items-center gap-1.5">
          <Badge variant="outline" className={cn("h-5 px-1.5 text-[10px] tabular-nums", priceChange > 0.005 ? "border-destructive/20 bg-destructive/5 text-destructive" : priceChange < -0.005 ? "border-credit/20 bg-credit/5 text-credit" : "text-muted-foreground")}>
            {priceChange > 0.005 ? "↑ " : priceChange < -0.005 ? "↓ " : "="}
            {formatMoney(Math.abs(priceChange), { currency: latest.currency, locale })}
          </Badge>
          <span className="text-[10px] text-muted-foreground">{translate("per")}{priceUnit ? ` ${translate(priceUnit)}` : ""} · {translate("since previous buy")}</span>
        </div>
      ) : null}

      {expanded ? (
        <div className="mt-3 ml-[52px] space-y-0 rounded-lg border border-border bg-secondary/35 px-3">
          {product.purchases.map((purchase, index) => {
            const unit = groceryUnitLabel(purchase);
            return (
              <div key={`${purchase.transactionId}-${index}`} className="flex items-center gap-3 border-b border-border/70 py-2.5 last:border-0">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-display">{purchase.merchant || translate("Store not recorded")}</p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">{dateLabel(purchase.date)}{purchase.quantity !== 1 ? ` · ${new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(purchase.quantity)} ${translate(unit ?? "pcs")}` : ""}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-medium tabular-nums text-display">{formatMoney(purchase.amount, { currency: purchase.currency, locale })}</p>
                  {unit ? <p className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">{formatMoney(groceryUnitPrice(purchase), { currency: purchase.currency, locale })} / {translate(unit)}</p> : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
