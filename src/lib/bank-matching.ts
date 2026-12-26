import { toPaisa } from "@/lib/money";
import type { TransactionDto } from "@/lib/types";

type BankPurchase = {
  account: string;
  amount: number;
  currency: string;
  date: string;
  merchant: string;
  type: string;
};

const dateGap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

export function merchantKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function sameBankPurchase(line: BankPurchase, entry: TransactionDto) {
  return (line.type === "expense" || line.type === "income") && entry.type === line.type &&
    entry.source !== "refund" && entry.account === line.account && entry.currency === line.currency &&
    toPaisa(entry.foreignAmount ?? entry.amount) === toPaisa(line.amount) && dateGap(entry.date, line.date) <= 3;
}

export function rankBankMatches(line: BankPurchase, entries: TransactionDto[]) {
  const name = merchantKey(line.merchant);
  return entries.filter((entry) => entry.source === "manual" && !entry.bankLineKey && sameBankPurchase(line, entry))
    .map((entry) => {
      const knownName = merchantKey(entry.merchant);
      const similarity = !name || !knownName ? 0
        : name === knownName ? 2 : name.includes(knownName) || knownName.includes(name) ? 1 : 0;
      return { entry, similarity, gap: dateGap(line.date, entry.date) };
    })
    .sort((a, b) => b.similarity - a.similarity || a.gap - b.gap || b.entry.date.localeCompare(a.entry.date))
    .slice(0, 3)
    .map(({ entry }) => entry);
}

export function bankMatchKey(line: { externalId: string; legacyExternalId?: string }, accountId: string) {
  return [line.externalId, line.legacyExternalId].filter((value): value is string => Boolean(value))
    .flatMap((value) => [value, `bank:${accountId}:${value}`]);
}
