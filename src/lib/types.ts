import type { CategoryKind, TxType } from "@/lib/constants";
import type { TransactionReceiptData } from "@/lib/receipt-parser";

export type TransactionDto = {
  id: string;
  externalId: string | null;
  refundOfId?: string | null;
  date: string;
  type: TxType;
  /** Always the book-currency value. Every total, summary and split reads this and nothing else. */
  amount: number;
  /** The currency the entry was typed in. */
  currency: string;
  /** What was typed, in `currency`; null for a base-currency entry. */
  foreignAmount: number | null;
  /** Book currency per unit of `currency`, null for a base-currency entry. */
  fxRate: number | null;
  category: string;
  merchant: string;
  account: string;
  accountId?: string | null;
  destinationAccount?: string | null;
  destinationAccountId?: string | null;
  transferDirection?: "in" | "out";
  reconciledAt?: string | null;
  bankLineKey?: string | null;
  bankLegacyKey?: string | null;
  bankBookedDate?: string | null;
  note: string;
  receiptData?: TransactionReceiptData | null;
  budgetMonths?: number;
  source: string;
  createdAt: string;
  updatedAt: string;
};

export type CategoryDto = {
  id: string;
  name: string;
  kind: CategoryKind;
  color: string;
  sortOrder: number;
};

export type AccountDto = {
  openingBalance?: number;
  currency?: string | null;
  id: string;
  name: string;
  sortOrder: number;
};

export type CategorySlice = {
  category: string;
  amount: number;
  count: number;
  color: string;
};

export type DaySpend = {
  date: string;
  label: string;
  spent: number;
};

export type PeriodSummary = {
  start: string;
  end: string;
  spent: number;
  credits: number;
  income: number;
  refunds?: number;
  transfers: number;
  net: number;
  expenseCount: number;
  creditCount: number;
  byCategory: CategorySlice[];
  daily: DaySpend[];
};

export type SummaryResponse = {
  today: string;
  timezone: string;
  totalCount: number;
  week: PeriodSummary;
  month: PeriodSummary;
};

export type ImportResult = {
  created: number;
  updated: number;
  unchanged?: number;
  matched?: number;
  invalid: { index: number; message: string }[];
};
