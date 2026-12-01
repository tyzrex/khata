import type { TransactionDto } from "@/lib/types";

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
};

export type GroceryProduct = {
  key: string;
  description: string;
  englishDescription: string | null;
  unit: string | null;
  currency: string;
  purchases: GroceryPurchase[];
};

function normalizedKey(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}%]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function comparableUnit(unit: string | null) {
  const normalized = (unit ?? "pcs").toLocaleLowerCase().replace(/\.$/, "");
  return /^(pc|pcs|piece|pieces|stk|st|item|items)$/.test(normalized) ? "pcs" : normalized;
}

/** Build a personal catalog from itemized grocery receipts already stored in the ledger. */
export function collectGroceryProducts(transactions: TransactionDto[]): GroceryProduct[] {
  const grouped = new Map<string, GroceryProduct>();

  for (const transaction of transactions) {
    if (transaction.type !== "expense" || !transaction.receiptData) continue;

    for (const item of transaction.receiptData.items) {
      const description = item.description.trim().replace(/\s+/g, " ");
      if (!description || /pfand|leergut|einwegpfand/i.test(description)) continue;

      const quantity = item.quantity || 1;
      const unit = item.unit?.trim() || null;
      const currency = transaction.currency.toUpperCase();
      const key = [normalizedKey(description), comparableUnit(unit), currency].join("|");
      const purchase: GroceryPurchase = {
        transactionId: transaction.id,
        date: transaction.date,
        merchant: transaction.merchant,
        description,
        englishDescription: item.englishDescription ?? null,
        amount: item.amount,
        quantity,
        unit,
        currency,
      };

      const product = grouped.get(key);
      if (product) {
        product.purchases.push(purchase);
      } else {
        grouped.set(key, { key, description, englishDescription: item.englishDescription ?? null, unit, currency, purchases: [purchase] });
      }
    }
  }

  return [...grouped.values()]
    .map((product) => {
      product.purchases.sort((a, b) => b.date.localeCompare(a.date) || b.transactionId.localeCompare(a.transactionId));
      product.description = product.purchases[0]!.description;
      product.englishDescription = product.purchases.find((purchase) => purchase.englishDescription)?.englishDescription ?? null;
      product.unit = product.purchases[0]!.unit;
      return product;
    })
    .sort((a, b) => b.purchases[0]!.date.localeCompare(a.purchases[0]!.date) || a.description.localeCompare(b.description));
}

export function groceryUnitPrice(purchase: GroceryPurchase) {
  const quantity = purchase.quantity > 0 ? purchase.quantity : 1;
  return purchase.amount / quantity;
}

export function groceryUnitLabel(purchase: GroceryPurchase) {
  return purchase.unit ?? (purchase.quantity !== 1 ? "pcs" : null);
}
