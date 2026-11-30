"use client";

import { useMemo } from "react";
import { useBookPreferences } from "@/components/khata-provider";
import { formatAmount, formatForeign, formatMoney, formatRate } from "@/lib/format";

/** Money formatters bound to the current book's currency and number locale. */
export function useMoneyFormat() {
  const preferences = useBookPreferences();
  return useMemo(
    () => ({
      ...preferences,
      money: (amount: number, style: "plain" | "in" | "out" = "plain") =>
        formatMoney(amount, { currency: preferences.currency, locale: preferences.locale, style }),
      amount: (value: number) => formatAmount(value, preferences.locale),
      foreign: (value: number, currency: string) => formatForeign(value, currency, preferences.locale),
      rate: (value: number) => formatRate(value, preferences.locale),
    }),
    [preferences],
  );
}
