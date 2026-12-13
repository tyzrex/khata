import { roundMoney } from "@/lib/money";

export type FxRatesPayload = {
  base: string;
  rates: Record<string, number>;
  updatedAt: string | null;
  source?: string;
  unavailable?: boolean;
};

/** Resolve an account's effective currency code, falling back to the book's base currency. */
export function effectiveAccountCurrency(account: { currency?: string | null } | null | undefined, baseCurrency: string): string {
  const raw = account?.currency?.trim().toUpperCase();
  return raw || baseCurrency.trim().toUpperCase();
}

/**
 * Compute base-currency units per 1 unit of `fromCurrency` from a `/latest/{base}` rates map.
 * (Upstream rates are `1 base = rates[target] target`, so `1 target = 1 / rates[target] base`.)
 */
export function rateToBase(fromCurrency: string, baseCurrency: string, rates: Record<string, number> | undefined | null): number | null {
  const from = fromCurrency.trim().toUpperCase();
  const base = baseCurrency.trim().toUpperCase();
  if (!from || !base) return null;
  if (from === base) return 1;
  const unitsPerBase = rates?.[from];
  if (typeof unitsPerBase !== "number" || !Number.isFinite(unitsPerBase) || unitsPerBase <= 0) return null;
  return Number((1 / unitsPerBase).toFixed(6));
}

export function convertToBase(
  amount: number,
  fromCurrency: string,
  baseCurrency: string,
  rates: Record<string, number> | undefined | null,
): number | null {
  const rate = rateToBase(fromCurrency, baseCurrency, rates);
  if (rate == null) return null;
  return roundMoney(amount * rate);
}

export function convertFromBase(
  amountInBase: number,
  toCurrency: string,
  baseCurrency: string,
  rates: Record<string, number> | undefined | null,
): number | null {
  const to = toCurrency.trim().toUpperCase();
  const base = baseCurrency.trim().toUpperCase();
  if (!to || !base) return null;
  if (to === base) return roundMoney(amountInBase);
  const unitsPerBase = rates?.[to];
  if (typeof unitsPerBase !== "number" || !Number.isFinite(unitsPerBase) || unitsPerBase <= 0) return null;
  return roundMoney(amountInBase * unitsPerBase);
}
