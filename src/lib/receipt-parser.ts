import { z } from "zod";
import { SHARED_CATEGORIES } from "@/lib/constants";
import { classifyGroceryCategory, GROCERY_CATEGORIES, normalizeGroceryCategory, type GroceryCategory } from "@/lib/grocery-categories";
import { roundMoney, toPaisa } from "@/lib/money";
import { fromPaisa } from "@/lib/split";

export const parsedReceiptItemSchema = z.object({
  description: z.string().trim().min(1).max(160),
  englishDescription: z.string().trim().min(1).max(160).nullable().default(null),
  amount: z.number().finite().positive().max(10_000_000),
  quantity: z.number().finite().positive().max(1_000_000).default(1),
  unit: z.string().trim().max(20).nullable().default(null),
  category: z.enum(GROCERY_CATEGORIES).nullable().optional(),
});

export const parsedReceiptSchema = z.object({
  merchant: z.string().trim().max(160).default(""),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .default(null),
  currency: z
    .string()
    .trim()
    .length(3)
    .transform((v) => v.toUpperCase())
    .nullable()
    .default(null),
  category: z.string().trim().max(40).nullable().default(null),
  items: z.array(parsedReceiptItemSchema).max(50),
  taxTip: z.number().finite().nonnegative().max(10_000_000).default(0),
  discountTotal: z.number().finite().nonnegative().max(10_000_000).default(0),
  total: z.number().finite().positive().max(10_000_000).nullable().default(null),
});

export type ParsedReceipt = z.infer<typeof parsedReceiptSchema>;

/** Receipt details kept with a personal transaction; the original image is never stored. */
export const transactionReceiptDataSchema = z.object({
  items: z.array(parsedReceiptItemSchema).min(1).max(50),
  taxTip: z.number().finite().nonnegative().max(10_000_000),
  discountTotal: z.number().finite().nonnegative().max(10_000_000),
  detectedTotal: z.number().finite().positive().max(10_000_000).nullable(),
});

export type TransactionReceiptData = z.infer<typeof transactionReceiptDataSchema>;
export type TransactionReceiptDataInput = z.input<typeof transactionReceiptDataSchema>;

type RawLine = { description: string; englishDescription?: string | null; amount: number; quantity: number; unit: string | null; category?: string | null };

const STORE_CATEGORY_HINTS: { match: RegExp; category: string }[] = [
  { match: /\b(rewe|edeka|lidl|aldi|netto|penny|kaufland|alnatura|denns|tegut|globus|dm|rossmann|müller|mueller|ikea|mediamarkt|saturn|amazon|obi|bauhaus|decathlon)\b/i, category: "Shopping" },
  { match: /\b(restaurant|cafe|bäckerei|backerei|baeckerei|bistro|pizza|burger|sushi|kebab|döner|doner|bar|pub|kitchen|thakali)\b/i, category: "Food" },
  { match: /\b(db|bahn|uber|bolt|taxi|shell|aral|esso|totalenergies|tankstelle|flixbus|lufthansa)\b/i, category: "Transport" },
  { match: /\b(hotel|hostel|airbnb|booking)\b/i, category: "Stay" },
];

export function inferReceiptCategory(text: string): string {
  for (const rule of STORE_CATEGORY_HINTS) {
    if (rule.match.test(text)) return rule.category;
  }
  return "Shopping";
}

function normalizeSharedCategoryOrNull(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/grocer|supermarket|markt|household/i.test(trimmed)) return "Shopping";
  const matched = SHARED_CATEGORIES.find((cat) => cat.toLowerCase() === trimmed.toLowerCase());
  return matched ?? trimmed.slice(0, 40);
}

/**
 * Fold negative discount / Pfand-return lines into positive items so every line
 * remains > 0 (required by `expenseItemsSchema`) while preserving the net total.
 */
export function applyReceiptDiscounts(lines: RawLine[]): { items: RawLine[]; discountTotal: number } {
  const positives = lines
    .filter((line) => toPaisa(line.amount) > 0 && line.description.trim().length > 0)
    .map((line) => ({
      description: line.description.trim().slice(0, 160),
      englishDescription: line.englishDescription?.trim().slice(0, 160) || null,
      quantity: line.quantity,
      unit: line.unit,
      category: line.category ?? null,
      paisa: toPaisa(line.amount),
    }));
  const negatives = lines.filter((line) => toPaisa(line.amount) < 0);

  let discountPaisa = negatives.reduce((sum, line) => sum + Math.abs(toPaisa(line.amount)), 0);
  if (discountPaisa <= 0 || positives.length === 0) {
    return {
      items: positives.map((item) => ({
        description: item.description,
        englishDescription: item.englishDescription,
        amount: fromPaisa(item.paisa),
        quantity: item.quantity,
        unit: item.unit,
        category: item.category,
      })),
      discountTotal: 0,
    };
  }

  const totalPositive = positives.reduce((sum, item) => sum + item.paisa, 0);
  if (discountPaisa >= totalPositive) {
    return {
      items: positives.map((item) => ({
        description: item.description,
        englishDescription: item.englishDescription,
        amount: fromPaisa(item.paisa),
        quantity: item.quantity,
        unit: item.unit,
        category: item.category,
      })),
      discountTotal: 0,
    };
  }

  const appliedDiscount = discountPaisa;
  // First reduce matching Pfand lines if any negative line mentions Pfand/Leergut.
  const pfandNegPaisa = negatives
    .filter((line) => /pfand|leergut/i.test(line.description))
    .reduce((sum, line) => sum + Math.abs(toPaisa(line.amount)), 0);
  let remaining = discountPaisa;

  if (pfandNegPaisa > 0) {
    let pfandLeft = Math.min(pfandNegPaisa, remaining);
    for (const item of positives) {
      if (pfandLeft <= 0) break;
      if (/pfand|leergut/i.test(item.description)) {
        const cut = Math.min(item.paisa, pfandLeft);
        if (cut > 0) {
          item.paisa -= cut;
          pfandLeft -= cut;
          remaining -= cut;
        }
      }
    }
  }

  // Spread any remaining coupon/discount proportionally across positive items still > 0.
  const eligible = positives.filter((item) => item.paisa > 0);
  if (remaining > 0 && eligible.length > 0) {
    const baseSum = eligible.reduce((sum, item) => sum + item.paisa, 0);
    if (remaining >= baseSum) {
      // Discount equals or exceeds remaining positive total; cannot keep positive lines.
      remaining = 0;
    } else {
      const cuts = eligible.map((item) => Math.floor((remaining * item.paisa) / baseSum));
      let rem = remaining - cuts.reduce((sum, c) => sum + c, 0);
      const order = eligible
        .map((item, idx) => ({ idx, paisa: item.paisa }))
        .sort((a, b) => b.paisa - a.paisa);
      for (const entry of order) {
        if (rem <= 0) break;
        if (eligible[entry.idx]!.paisa - cuts[entry.idx]! > 1) {
          cuts[entry.idx] += 1;
          rem -= 1;
        }
      }
      for (let i = 0; i < eligible.length; i += 1) {
        eligible[i]!.paisa = Math.max(1, eligible[i]!.paisa - cuts[i]!);
      }
    }
  }

  discountPaisa = appliedDiscount;
  return {
    items: positives.filter((item) => item.paisa > 0).map((item) => ({
      description: item.description,
      englishDescription: item.englishDescription,
      amount: fromPaisa(item.paisa),
      quantity: item.quantity,
      unit: item.unit,
      category: item.category,
    })),
    discountTotal: fromPaisa(discountPaisa),
  };
}

function parseLocaleNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) return null;
  let normalized = cleaned;
  if (/^-?\d{1,3}(\.\d{3})*,\d{2}$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d+,\d{2}$/.test(cleaned)) {
    normalized = cleaned.replace(",", ".");
  } else if (/^-?\d{1,3}(,\d{3})*\.\d{2}$/.test(cleaned)) {
    normalized = cleaned.replace(/,/g, "");
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? roundMoney(num) : null;
}

function parseReceiptQuantity(rawLabel: string): { description: string; quantity: number; unit: string | null } {
  const decimal = "\\d+(?:[.,]\\d+)?";
  const units = "kg|g|mg|l|ml|cl|stk|st\\.?|pcs?|pieces?";
  const forms = [
    new RegExp(`^(.*?)\\s+(${decimal})\\s*[x×*]\\s*${decimal}$`, "i"),
    new RegExp(`^(.*?)\\s+(${decimal})\\s*[x×*]$`, "i"),
    new RegExp(`^(.*?)\\s+(${decimal})\\s*(${units})$`, "i"),
    new RegExp(`^(${decimal})\\s*[x×*]\\s+(.+)$`, "i"),
    new RegExp(`^(${decimal})\\s*(${units})\\s+(.+)$`, "i"),
  ];
  for (let index = 0; index < forms.length; index += 1) {
    const match = rawLabel.trim().match(forms[index]!);
    if (!match) continue;
    const prefixForm = index >= 3;
    const quantity = Number((match[prefixForm ? 1 : 2] ?? "").replace(",", "."));
    if (!Number.isFinite(quantity) || quantity <= 0) continue;

    const description = index === 2 ? match[1] ?? "" : index === 4 ? match[3] ?? "" : prefixForm ? match[2] ?? "" : match[1] ?? "";
    const rawUnit = index === 2 ? match[3] ?? null : index === 4 ? match[2] ?? null : null;
    const normalizedUnit = rawUnit?.toLowerCase().replace(/\.$/, "") ?? null;
    const unit = normalizedUnit && /^(stk|st|pc|pcs|piece|pieces)$/.test(normalizedUnit) ? "pcs" : normalizedUnit;
    const cleanDescription = description.trim().replace(/\s{2,}/g, " ");
    if (cleanDescription) return { description: cleanDescription, quantity, unit };
  }
  return { description: rawLabel.trim().replace(/\s{2,}/g, " "), quantity: 1, unit: null };
}

function parseReceiptMultiplier(raw: string): { quantity: number; unitPrice: number } | null {
  const match = raw.trim().match(/^(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d{1,2})?)$/i);
  if (!match) return null;
  const quantity = Number(match[1]!.replace(",", "."));
  const unitPrice = parseLocaleNumber(match[2]!);
  return Number.isFinite(quantity) && quantity > 0 && unitPrice !== null && unitPrice > 0
    ? { quantity, unitPrice }
    : null;
}

function looksLikeReceiptItemDescription(line: string): boolean {
  const value = line.trim();
  if (value.length < 2 || value.length > 100 || !/[a-zäöüß]/i.test(value)) return false;
  if (/^(?:preis|eur|summe|total|gesamt|mwst|ust|steuer|netto|brutto|kartenzahlung|karte|filiale|kasse|tel\.?|www\.|https?:|datum|uhrzeit|kaufland card|payback|bitte beleg)/i.test(value)) return false;
  if (/^(?:\d{1,2}[./-]){2}\d{2,4}\b/.test(value)) return false;
  return true;
}

function validIsoDate(yearStr: string, monthStr: string, dayStr: string): string | null {
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const MONTH_MAP: Record<string, string> = {
  jan: "01", januar: "01", january: "01",
  feb: "02", februar: "02", february: "02",
  mar: "03", mär: "03", maerz: "03", märz: "03", march: "03",
  apr: "04", april: "04",
  may: "05", mai: "05",
  jun: "06", juni: "06", june: "06",
  jul: "07", juli: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", okt: "10", oktober: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", dez: "12", dezember: "12", december: "12",
};

export function normalizeReceiptDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = raw.trim();
  const iso = text.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
  if (iso) return validIsoDate(iso[1]!, iso[2]!, iso[3]!);

  const dmy = text.match(/\b(0?[1-9]|[12]\d|3[01])[./-]\s*(0?[1-9]|1[0-2])[./-]\s*(20\d{2}|\d{2})\b/);
  if (dmy) {
    const year = dmy[3]!.length === 2 ? `20${dmy[3]}` : dmy[3]!;
    return validIsoDate(year, dmy[2]!, dmy[1]!);
  }

  const namedDayFirst = text.match(/\b(0?[1-9]|[12]\d|3[01])\.?\s+(jan(?:uar|uary)?|feb(?:ruar|uary)?|m[äa]r(?:z|ch)?|apr(?:il)?|ma[iy]|jun[ei]?|jul[iy]?|aug(?:ust)?|sep(?:t|tember)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cz](?:ember)?)\.?\s+(20\d{2})\b/i);
  if (namedDayFirst) {
    const month = MONTH_MAP[namedDayFirst[2]!.toLowerCase()];
    if (month) return validIsoDate(namedDayFirst[3]!, month, namedDayFirst[1]!);
  }

  const namedMonthFirst = text.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun[e]?|jul[y]?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(0?[1-9]|[12]\d|3[01]),?\s+(20\d{2})\b/i);
  if (namedMonthFirst) {
    const month = MONTH_MAP[namedMonthFirst[1]!.toLowerCase()];
    if (month) return validIsoDate(namedMonthFirst[3]!, month, namedMonthFirst[2]!);
  }

  return null;
}

function extractDate(text: string): string | null {
  return normalizeReceiptDate(text);
}

function extractCurrency(text: string): string | null {
  if (/€|\bEUR\b/i.test(text)) return "EUR";
  if (/\bCHF\b/i.test(text)) return "CHF";
  if (/£|\bGBP\b/i.test(text)) return "GBP";
  if (/\bNPR\b|\bRs\.?\b|रू/i.test(text)) return "NPR";
  if (/\$|\bUSD\b/i.test(text)) return "USD";
  return null;
}

const SUMMARY_LINE = /^(summe|total|gesamt|zu zahlen|betrag|subtotal|zwischensumme|mwst|ust|steuer|netto|brutto|bar|karte|ec-karte|debit|credit|visa|mastercard|rückgeld|ruckgeld|gegeben|tse|bon-nr|kasse|beleg|ust-id|[a-z]\s+\d{1,2}(?:[.,]\d+)?\s*%)/i;
const TOTAL_LINE = /\b(summe|gesamt|total|zu zahlen)\b/i;
const TIP_LINE = /\b(tip|trinkgeld|service charge)\b/i;

function resolveItemCategory(item: { description: string; englishDescription?: string | null; category?: string | null }): GroceryCategory {
  if (item.category) {
    const explicit = normalizeGroceryCategory(item.category, "other");
    if (explicit !== "other") return explicit;
  }
  return classifyGroceryCategory(`${item.description} ${item.englishDescription ?? ""}`);
}

/** Deterministic parser for pasted supermarket eBon / receipt text (no API key needed). */
export function parseReceiptText(rawText: string): ParsedReceipt {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let merchant = "";
  const retailer = lines.some((line) => /\bnetto(?:\s+marken[- ]discount)?\b/i.test(line))
    ? "Netto"
    : lines.some((line) => /\bkaufland\b/i.test(line))
      ? "Kaufland"
      : "";
  if (retailer) merchant = retailer;
  for (const line of lines.slice(0, 5)) {
    if (!merchant && line.length >= 2 && !/\d{2}\.\d{2}\.\d{2,4}/.test(line) && !/^(tel|www|http|ust|steuernr|uid)/i.test(line)) {
      merchant = line.slice(0, 80);
      break;
    }
  }

  const date = extractDate(rawText);
  const currency = extractCurrency(rawText);
  const rawItems: RawLine[] = [];
  let detectedTotal: number | null = null;
  let taxTip = 0;
  let pendingQuantity: number | null = null;
  let pendingDescription: string | null = null;

  // Matches trailing price like "1,99", "-0,25", "12.50", optionally followed by tax code A/B/* and currency symbol.
  const priceTail = /^(.*?)\s+(-?(?:\d{1,3}(?:[.,]\d{3})*|\d+)[.,]\d{2})(?:\s*(?:\*?\s*[A-Z]{1,2}|\*|EUR|€|\$|USD|CHF|GBP|£))?$/i;

  for (const line of lines) {
    const standaloneMultiplier = parseReceiptMultiplier(line);
    if (standaloneMultiplier) {
      pendingQuantity = standaloneMultiplier.quantity;
      continue;
    }
    const match = line.match(priceTail);
    if (!match) {
      if (looksLikeReceiptItemDescription(line)) pendingDescription = line;
      continue;
    }
    const rawLabel = match[1]!.replace(/\s{2,}/g, " ").trim();
    const amount = parseLocaleNumber(match[2]!);
    if (amount === null || amount === 0) {
      pendingDescription = null;
      continue;
    }

    const multiplierLabel = parseReceiptMultiplier(rawLabel);
    const parsedQuantity = parseReceiptQuantity(rawLabel);
    const label = multiplierLabel ? pendingDescription ?? "" : parsedQuantity.description;
    const quantity = multiplierLabel ? multiplierLabel.quantity : pendingQuantity ?? parsedQuantity.quantity;
    const unit = multiplierLabel ? "pcs" : parsedQuantity.unit;
    pendingQuantity = null;
    pendingDescription = null;

    if (TIP_LINE.test(label) && amount > 0) {
      taxTip = roundMoney(taxTip + amount);
      continue;
    }
    if (TOTAL_LINE.test(label) && amount > 0) {
      detectedTotal = amount;
      continue;
    }
    if (!label || SUMMARY_LINE.test(label)) continue;

    rawItems.push({ description: label, amount, quantity, unit });
  }

  const { items, discountTotal } = applyReceiptDiscounts(rawItems);
  const itemsSum = roundMoney(items.reduce((sum, item) => sum + item.amount, 0));

  const classifiedItems = items.slice(0, 50).map((item) => ({
    ...item,
    category: resolveItemCategory(item),
  }));

  return parsedReceiptSchema.parse({
    merchant,
    date,
    currency,
    category: inferReceiptCategory(`${merchant}\n${rawText}`),
    items: classifiedItems,
    taxTip,
    discountTotal,
    total: detectedTotal ?? (itemsSum > 0 ? roundMoney(itemsSum + taxTip) : null),
  });
}

export function normalizeParsedReceipt(input: {
  merchant?: string | null;
  date?: string | null;
  currency?: string | null;
  category?: string | null;
  items?: { description: string; englishDescription?: string | null; amount: number; quantity?: number; unit?: string | null; category?: string | null }[];
  taxTip?: number | null;
  total?: number | null;
}): ParsedReceipt {
  const { items, discountTotal } = applyReceiptDiscounts(
    (input.items ?? []).map((item) => ({
      ...item,
      quantity: item.quantity ?? 1,
      unit: item.unit ?? null,
    })),
  );
  const itemsSum = roundMoney(items.reduce((sum, item) => sum + item.amount, 0));
  const taxTip = input.taxTip && input.taxTip > 0 ? roundMoney(input.taxTip) : 0;
  const normalizedDate = normalizeReceiptDate(input.date);
  const normalizedCurrency =
    input.currency && /^[A-Za-z]{3}$/.test(input.currency.trim()) ? input.currency.trim().toUpperCase() : null;
  const total = input.total && input.total > 0 ? roundMoney(input.total) : itemsSum > 0 ? roundMoney(itemsSum + taxTip) : null;

  return parsedReceiptSchema.parse({
    merchant: input.merchant?.trim().slice(0, 160) ?? "",
    date: normalizedDate,
    currency: normalizedCurrency,
    category: normalizeSharedCategoryOrNull(input.category) ?? inferReceiptCategory(input.merchant ?? ""),
    items: items.slice(0, 50).map((item) => ({
      ...item,
      category: resolveItemCategory(item),
    })),
    taxTip,
    discountTotal,
    total,
  });
}
