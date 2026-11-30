import { currencySymbol, DEFAULT_CURRENCY } from "@/lib/constants";
import { AD_STYLE, dateView, type DateStyle } from "@/lib/nepali-date";

const formatterCache = new Map<string, Intl.NumberFormat>();

function numberFormatter(locale: string, minimumFractionDigits: number, maximumFractionDigits: number) {
  const key = `${locale}:${minimumFractionDigits}:${maximumFractionDigits}`;
  let cached = formatterCache.get(key);
  if (!cached) {
    cached = new Intl.NumberFormat(locale, { minimumFractionDigits, maximumFractionDigits });
    formatterCache.set(key, cached);
  }
  return cached;
}

/** Whole units stay bare ("2,970" / "2.970"); fractional cents/paisa always show two digits. */
function amountText(value: number, locale = "en-IN") {
  const cents = Math.round(Math.abs(value) * 100);
  return cents % 100 === 0
    ? numberFormatter(locale, 0, 0).format(cents / 100)
    : numberFormatter(locale, 2, 2).format(cents / 100);
}

function moneyUnit(currency: string, locale: string) {
  const code = currency.trim().toUpperCase();
  if (code === "EUR") return "€";
  if (code === "NPR") return "NPR";
  if (locale.startsWith("de")) {
    if (code === "USD") return "$";
    if (code === "GBP") return "£";
    return code;
  }
  return currencySymbol(code);
}

export function formatMoney(
  amount: number,
  options: { currency?: string; locale?: string; style?: "plain" | "in" | "out" } = {},
) {
  const { currency = DEFAULT_CURRENCY, locale = "de-DE", style = "plain" } = options;
  const abs = amountText(amount, locale);
  const sign = style === "out" || (style === "plain" && amount < 0) ? "−" : style === "in" ? "+" : "";
  const unit = moneyUnit(currency, locale);

  if (locale.startsWith("de")) {
    return `${sign}${abs} ${unit}`;
  }

  const spacer = unit.length === 1 ? "" : unit.endsWith(" ") ? "" : " ";
  return `${sign}${unit}${spacer}${abs}`;
}

export function formatNpr(amount: number, style: "plain" | "in" | "out" = "plain") {
  return formatMoney(amount, { currency: "NPR", locale: "en-IN", style });
}

/** "Thursday 8 October" or, in BS, "Thursday 22 Ashwin". */
export function formatLongDate(iso: string, style: DateStyle = AD_STYLE) {
  const view = dateView(iso, style);
  if (style.script === "de") return `${view.weekdayLong}, ${view.day}. ${view.monthLong}`;
  return `${view.weekdayLong} ${view.num(view.day)} ${view.monthLong}`;
}

/** "Thursday 8 Oct" or, in BS, "बिहिवार २२ असोज". Weekdays stay whole; short forms like "बिहि" read as typos. */
export function formatEntryDate(iso: string, style: DateStyle = AD_STYLE) {
  const view = dateView(iso, style);
  if (style.script === "de") return `${view.weekdayShort}, ${view.day}. ${view.monthShort}`;
  return `${view.weekdayLong} ${view.num(view.day)} ${view.monthShort}`;
}

/** "8 Oct 2026" or, in BS, "22 Ashwin 2083". */
export function formatFullDate(iso: string, style: DateStyle = AD_STYLE) {
  const view = dateView(iso, style);
  if (style.script === "de") return `${view.day}. ${view.monthShort} ${view.year}`;
  return `${view.num(view.day)} ${view.monthShort} ${view.num(view.year)}`;
}

/** "October 2026" or, in BS, "Ashwin 2083". */
export function formatMonthYear(iso: string, style: DateStyle = AD_STYLE) {
  const view = dateView(iso, style);
  return `${view.monthLong} ${view.num(view.year)}`;
}

export function formatRange(start: string, end: string, style: DateStyle = AD_STYLE) {
  const from = dateView(start, style);
  const to = dateView(end, style);
  const sameMonth = from.month === to.month && from.year === to.year;
  if (style.script === "de") {
    const head = `${from.day}.${sameMonth ? "" : ` ${from.monthShort}`}${from.year === to.year ? "" : ` ${from.year}`}`;
    return `${head} – ${to.day}. ${to.monthShort} ${to.year}`;
  }
  const startText = `${from.num(from.day)}${sameMonth ? "" : ` ${from.monthShort}`}${from.year === to.year ? "" : ` ${from.num(from.year)}`}`;
  return `${startText} – ${to.num(to.day)} ${to.monthShort} ${to.num(to.year)}`;
}

/** Grouped number with no currency prefix, for hero figures with a separate unit label. */
export function formatAmount(amount: number, locale = "en-IN") {
  return amountText(amount, locale);
}

/**
 * A foreign amount as it was typed, with its own symbol: "$20.00", "RM500", "20,50 $".
 * Only ever used next to the book-currency figure it converted to, never instead of it.
 */
export function formatForeign(amount: number, currency: string, locale = "en-IN") {
  const abs = amountText(amount, locale);
  if (locale.startsWith("de")) {
    const unit = moneyUnit(currency, locale);
    return `${abs} ${unit}`;
  }
  return `${currencySymbol(currency)}${abs}`;
}

/** An exchange rate. Trims to what matters: "134", "134.25", "0.0123". */
export function formatRate(rate: number, locale = "en-IN") {
  return numberFormatter(locale, 0, 4).format(rate);
}

/** Normalise typed decimal input according to locale decimal separator rules. */
export function cleanDecimalInput(raw: string, locale: string) {
  if (locale.startsWith("de")) {
    return raw.replace(/[^\d.,]/g, "").replace(/,/g, ".");
  }
  return raw.replace(/[^\d.,]/g, "").replace(/,/g, "");
}
