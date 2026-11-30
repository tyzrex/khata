import { z } from "zod";
import { CURRENCIES, DEFAULT_CURRENCY, DEFAULT_TIMEZONE } from "@/lib/constants";

export const BOOK_LOCALES = [
  { id: "de-DE", label: "German", sample: "1.234,56 €" },
  { id: "en-IE", label: "International (EU)", sample: "€1,234.56" },
  { id: "en-US", label: "US English", sample: "$1,234.56" },
  { id: "en-IN", label: "South Asian", sample: "NPR 1,23,456.78" },
] as const;

export type BookLocale = (typeof BOOK_LOCALES)[number]["id"];

export const BOOK_TIMEZONES = [
  { id: "Europe/Berlin", label: "Berlin (CET / CEST)" },
  { id: "Europe/Vienna", label: "Vienna (CET / CEST)" },
  { id: "Europe/Zurich", label: "Zurich (CET / CEST)" },
  { id: "Europe/London", label: "London (GMT / BST)" },
  { id: "Asia/Kathmandu", label: "Kathmandu (NPT)" },
  { id: "America/New_York", label: "New York (EST / EDT)" },
  { id: "UTC", label: "UTC" },
] as const;

export type BookPreferences = {
  currency: string;
  locale: string;
  timezone: string;
};

export const DEFAULT_BOOK_PREFERENCES: BookPreferences = {
  currency: DEFAULT_CURRENCY,
  locale: "de-DE",
  timezone: DEFAULT_TIMEZONE,
};

export function isValidTimeZone(zone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function isValidLocale(locale: string): boolean {
  try {
    return Intl.NumberFormat.supportedLocalesOf([locale]).length > 0;
  } catch {
    return false;
  }
}

export const bookPreferencesSchema = z.object({
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a three-letter code like EUR or NPR"),
  locale: z
    .string()
    .trim()
    .min(2)
    .max(35)
    .refine(isValidLocale, "Pick a valid number format locale"),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine(isValidTimeZone, "Pick a valid IANA timezone like Europe/Berlin"),
});

export const SUPPORTED_CURRENCY_CODES = CURRENCIES.map((c) => c.code);
