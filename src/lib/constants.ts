export const ACCOUNTS = ["Girokonto", "Tagesgeld", "Credit card", "PayPal", "Cash"] as const;

/** Seeds the `accounts` table for a new book. Ordered the way people list them. */
export const DEFAULT_ACCOUNTS = ACCOUNTS.map((name, index) => ({ name, sortOrder: (index + 1) * 10 }));
export const TX_TYPES = ["expense", "income", "transfer"] as const;
export const CATEGORY_KINDS = ["expense", "income", "transfer", "any"] as const;

/**
 * Categories for shared expenses.
 *
 * Deliberately a fixed vocabulary rather than the owner's personal ledger
 * categories: a joined member can read every expense in the group, so reusing
 * the owner's private category list would leak what they spend on into a book
 * they are only part of. Seven fixed values cost almost nothing and keep the
 * shared book self-contained. `null` on a row means "not categorised yet".
 */
export const SHARED_CATEGORIES = ["Food", "Transport", "Stay", "Shopping", "Bills", "Entertainment", "Other"] as const;
export type SharedCategory = (typeof SHARED_CATEGORIES)[number];

export type AccountName = (typeof ACCOUNTS)[number];
export type TxType = (typeof TX_TYPES)[number];
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

// Category palette built around the violet brand. Semantic green/red stay reserved
// for up/down amounts, so neither leads the list.
export const SWATCHES = [
  "#7461ff",
  "#f5a524",
  "#0ea5e9",
  "#14b8a6",
  "#ec4899",
  "#f97316",
  "#64748b",
  "#a1a1aa",
] as const;

export const DEFAULT_CATEGORIES: {
  name: string;
  kind: CategoryKind;
  color: string;
  sortOrder: number;
}[] = [
  { name: "Rent", kind: "expense", color: "#7461ff", sortOrder: 5 },
  { name: "Groceries", kind: "expense", color: "#14b8a6", sortOrder: 8 },
  { name: "Food", kind: "expense", color: "#f5a524", sortOrder: 10 },
  { name: "Transport", kind: "expense", color: "#0ea5e9", sortOrder: 20 },
  { name: "Parking", kind: "expense", color: "#64748b", sortOrder: 30 },
  { name: "Entertainment", kind: "expense", color: "#ec4899", sortOrder: 40 },
  { name: "Shopping", kind: "expense", color: "#f97316", sortOrder: 50 },
  { name: "Bills", kind: "expense", color: "#8b5cf6", sortOrder: 60 },
  { name: "Insurance", kind: "expense", color: "#6366f1", sortOrder: 62 },
  { name: "Subscriptions", kind: "expense", color: "#d946ef", sortOrder: 64 },
  { name: "Health", kind: "expense", color: "#10b981", sortOrder: 70 },
  { name: "Transfer", kind: "transfer", color: "#a1a1aa", sortOrder: 80 },
  { name: "Income", kind: "income", color: "#14a058", sortOrder: 90 },
  { name: "Other", kind: "any", color: "#71717a", sortOrder: 100 },
];

/**
 * Currencies an entry may be recorded in.
 *
 * Every amount is stored in the book's base currency (EUR by default, configurable
 * per user) — that is the only thing totals, summaries, and splits ever see. This
 * list is about the currency a person *typed*: an expense in NPR or a subscription
 * charged in USD should say what it really was instead of a converted number nobody
 * can check.
 *
 * Any other three-letter code is accepted too. The list only decides which codes
 * get a symbol and a friendly name in the picker.
 */
export const CURRENCIES = [
  { code: "EUR", symbol: "€", name: "Euro" },
  { code: "NPR", symbol: "रू", name: "Nepalese rupee" },
  { code: "USD", symbol: "$", name: "US dollar" },
  { code: "GBP", symbol: "£", name: "Pound sterling" },
  { code: "CHF", symbol: "CHF ", name: "Swiss franc" },
  { code: "AUD", symbol: "A$", name: "Australian dollar" },
  { code: "CAD", symbol: "C$", name: "Canadian dollar" },
  { code: "AED", symbol: "AED ", name: "UAE dirham" },
  { code: "QAR", symbol: "QAR ", name: "Qatari riyal" },
  { code: "SAR", symbol: "SAR ", name: "Saudi riyal" },
  { code: "MYR", symbol: "RM", name: "Malaysian ringgit" },
  { code: "KRW", symbol: "₩", name: "South Korean won" },
  { code: "JPY", symbol: "¥", name: "Japanese yen" },
  { code: "SGD", symbol: "S$", name: "Singapore dollar" },
  { code: "HKD", symbol: "HK$", name: "Hong Kong dollar" },
  { code: "CNY", symbol: "CN¥", name: "Chinese yuan" },
  { code: "INR", symbol: "₹", name: "Indian rupee" },
  { code: "KWD", symbol: "KWD ", name: "Kuwaiti dinar" },
  { code: "BHD", symbol: "BHD ", name: "Bahraini dinar" },
  { code: "OMR", symbol: "OMR ", name: "Omani rial" },
  { code: "THB", symbol: "฿", name: "Thai baht" },
] as const;

export const DEFAULT_CURRENCY = "EUR";
export const DEFAULT_TIMEZONE = "Europe/Berlin";
export const CURRENCY_CODES = CURRENCIES.map((currency) => currency.code);

const CURRENCY_SYMBOLS = new Map<string, string>(CURRENCIES.map((currency) => [currency.code, currency.symbol]));

/** The symbol for a code we ship, or the bare code for one we do not. */
export function currencySymbol(code: string) {
  const upper = code.trim().toUpperCase();
  return CURRENCY_SYMBOLS.get(upper) ?? `${upper} `;
}

export const KATHMANDU = "Asia/Kathmandu";
