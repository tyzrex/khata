"use client";

import { useMemo } from "react";
import { useBookPreferences } from "@/components/khata-provider";
import { MONEY_MASK, usePrivacy } from "@/components/use-privacy";
import { formatAmount, formatForeign, formatMoney, formatRate } from "@/lib/format";

/** Money formatters bound to the current book's currency, locale, and global privacy mode. */
export function useMoneyFormat() {
  const preferences = useBookPreferences();
  const { hidden } = usePrivacy();
  return useMemo(
    () => ({
      ...preferences,
      hidden,
      money: (amount: number, style: "plain" | "in" | "out" = "plain") =>
        hidden ? MONEY_MASK : formatMoney(amount, { currency: preferences.currency, locale: preferences.locale, style }),
      rawMoney: (amount: number, style: "plain" | "in" | "out" = "plain") =>
        formatMoney(amount, { currency: preferences.currency, locale: preferences.locale, style }),
      amount: (value: number) => (hidden ? MONEY_MASK : formatAmount(value, preferences.locale)),
      rawAmount: (value: number) => formatAmount(value, preferences.locale),
      foreign: (value: number, currency: string) => (hidden ? MONEY_MASK : formatForeign(value, currency, preferences.locale)),
      rawForeign: (value: number, currency: string) => formatForeign(value, currency, preferences.locale),
      rate: (value: number) => formatRate(value, preferences.locale),
    }),
    [preferences, hidden],
  );
}
