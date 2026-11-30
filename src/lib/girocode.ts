import { z } from "zod";

/** Strips spaces and lowercases nothing away: IBANs are compared upper-case and unspaced. */
export function normalizeIban(value: string) {
  return value.replace(/\s+/g, "").toUpperCase();
}

/** ISO 13616 mod-97 check. Catches typos before a QR sends money to a wrong account. */
export function isValidIban(value: string) {
  const iban = normalizeIban(value);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`;
  let remainder = 0;
  for (const char of rearranged) {
    const digits = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** Groups of four, the way banks print it: DE89 3704 0044 0532 0130 00. */
export function formatIban(value: string) {
  return normalizeIban(value).replace(/(.{4})/g, "$1 ").trim();
}

/** Accepts `lena`, `@lena`, `paypal.me/lena` or a full URL and keeps the handle. */
export function normalizePaypal(value: string) {
  return value
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^(www\.)?paypal\.me\//i, "")
    .replace(/^@/, "")
    .replace(/\/.*$/, "");
}

export function paypalLink(handle: string, amount?: number, currency = "EUR") {
  const base = `https://paypal.me/${encodeURIComponent(normalizePaypal(handle))}`;
  const code = currency.trim().toUpperCase() || "EUR";
  return amount && amount > 0 ? `${base}/${amount.toFixed(2)}${code}` : base;
}

/**
 * EPC069-12 "GiroCode" payload, version 002 (BIC optional inside the EEA).
 * Banking apps across Germany scan it and prefill recipient, IBAN, amount and reference.
 */
export function epcPayload({ name, iban, amount, reference }: { name: string; iban: string; amount: number; reference?: string }) {
  const lines = [
    "BCD",
    "002",
    "1",
    "SCT",
    "",
    name.trim().slice(0, 70),
    normalizeIban(iban),
    amount > 0 ? `EUR${amount.toFixed(2)}` : "",
    "",
    "",
    (reference ?? "").trim().slice(0, 140),
  ];
  return lines.join("\n");
}

const emptyToNull = (value: unknown) => (typeof value === "string" && value.trim() === "" ? null : value);

export const paymentDetailsSchema = z.object({
  iban: z.preprocess(
    emptyToNull,
    z
      .string()
      .transform(normalizeIban)
      .refine(isValidIban, "That IBAN does not look right. Check for a typo.")
      .nullable(),
  ),
  paypal: z.preprocess(
    emptyToNull,
    z
      .string()
      .transform(normalizePaypal)
      .refine((handle) => /^[A-Za-z0-9._-]{1,40}$/.test(handle), "Use your PayPal.me name, like lenamueller")
      .nullable(),
  ),
});

export type PaymentDetails = z.infer<typeof paymentDetailsSchema>;
