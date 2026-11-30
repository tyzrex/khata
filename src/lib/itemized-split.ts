import { z } from "zod";
import { MAX_AMOUNT, moneySchema } from "@/lib/schemas";
import {
  SPLIT_MODES,
  ShareInputError,
  buildSplits,
  fromPaisa,
  toPaisa,
} from "@/lib/split";

const expenseItemSchema = z.object({
      description: z.string().trim().min(1).max(160),
      amount: moneySchema,
      quantity: z.number().finite().positive().max(1_000_000).default(1),
      unit: z.string().trim().max(20).nullable().default(null),
      splitMode: z.enum(SPLIT_MODES),
      splits: z
        .array(
          z.object({
            personId: z.string().trim().min(1).max(100),
            amount: z.number().finite().nonnegative().max(MAX_AMOUNT),
            weight: z.number().finite().nonnegative().max(1_000_000).nullable(),
          }),
        )
        .min(1)
        .max(40),
    });

export const expenseItemsSchema = z
  .array(expenseItemSchema)
  .min(1)
  .max(50);

// Input type keeps quantity/unit optional for existing callers and older JSON rows;
// parsing through expenseItemsSchema supplies their defaults.
export type ExpenseItem = z.input<typeof expenseItemSchema>;

/** Item shares must agree with both the receipt total and every person's overall share. */
export function validateExpenseItems(
  items: ExpenseItem[],
  amount: number,
  splits: { personId: string; amount: number }[],
) {
  const totals = new Map<string, number>();
  let total = 0;
  for (const item of items) {
    const seen = new Set<string>();
    let itemTotal = 0;
    for (const share of item.splits) {
      if (seen.has(share.personId))
        throw new ShareInputError("A person appears twice on a receipt item.");
      seen.add(share.personId);
      const paisa = toPaisa(share.amount);
      if (!Number.isFinite(paisa) || paisa < 0)
        throw new ShareInputError("Receipt shares must be zero or more.");
      itemTotal += paisa;
      totals.set(share.personId, (totals.get(share.personId) ?? 0) + paisa);
    }
    if (itemTotal !== toPaisa(item.amount))
      throw new ShareInputError(
        `Shares for "${item.description}" do not add up to its amount.`,
      );
    const calculated = buildSplits({
      mode: item.splitMode,
      total: item.amount,
      paidById: item.splits[0]!.personId,
      participants: item.splits.map((share) => ({
        personId: share.personId,
        amount: share.amount,
        weight: share.weight ?? undefined,
      })),
    });
    if (
      calculated.some(
        (share, index) =>
          toPaisa(share.amount) !== toPaisa(item.splits[index]!.amount),
      )
    )
      throw new ShareInputError(
        `Shares for "${item.description}" do not match its split method.`,
      );
    total += itemTotal;
  }
  if (total !== toPaisa(amount))
    throw new ShareInputError(
      "Receipt items must add up to the expense total.",
    );
  const overall = new Map(
    splits.map((share) => [share.personId, toPaisa(share.amount)]),
  );
  for (const personId of new Set([...totals.keys(), ...overall.keys()])) {
    if ((totals.get(personId) ?? 0) !== (overall.get(personId) ?? 0))
      throw new ShareInputError(
        "Receipt items do not match the overall shares. Send updated items, or items: null to replace the receipt with a total-only split.",
      );
  }
}

/** Combine itemized receipt lines into the overall total and per-person split amounts. */
export function summarizeExpenseItems(items: ExpenseItem[]): {
  total: number;
  splits: { personId: string; amount: number }[];
} {
  const perPerson = new Map<string, number>();
  let totalPaisa = 0;
  for (const item of items) {
    totalPaisa += toPaisa(item.amount);
    for (const share of item.splits) {
      perPerson.set(share.personId, (perPerson.get(share.personId) ?? 0) + toPaisa(share.amount));
    }
  }
  return {
    total: fromPaisa(totalPaisa),
    splits: [...perPerson.entries()].map(([personId, paisa]) => ({ personId, amount: fromPaisa(paisa) })),
  };
}

/** Build a tax/tip receipt line split proportionally to each person's subtotal (or equally). */
export function buildTaxTipItem(
  description: string,
  amount: number,
  baseSplits: { personId: string; amount: number }[],
  mode: "proportional" | "equal",
): ExpenseItem | null {
  const paisa = toPaisa(amount);
  if (!Number.isFinite(paisa) || paisa <= 0 || baseSplits.length === 0) return null;
  const active = baseSplits.filter((share) => toPaisa(share.amount) > 0);
  const pool = active.length > 0 ? active : baseSplits;
  if (mode === "equal") {
    const calculated = buildSplits({
      mode: "equal",
      total: fromPaisa(paisa),
      paidById: pool[0]!.personId,
      participants: pool.map((share) => ({ personId: share.personId })),
    });
    return {
      description: description.trim() || "Tax & tip",
      amount: fromPaisa(paisa),
      quantity: 1,
      unit: null,
      splitMode: "equal",
      splits: calculated,
    };
  }
  const positiveWeights = pool.filter((share) => toPaisa(share.amount) > 0);
  if (positiveWeights.length === 0) return buildTaxTipItem(description, amount, baseSplits, "equal");
  const calculated = buildSplits({
    mode: "shares",
    total: fromPaisa(paisa),
    paidById: positiveWeights[0]!.personId,
    participants: positiveWeights.map((share) => ({ personId: share.personId, weight: fromPaisa(toPaisa(share.amount)) })),
  });
  return {
    description: description.trim() || "Tax & tip",
    amount: fromPaisa(paisa),
    quantity: 1,
    unit: null,
    splitMode: "shares",
    splits: calculated,
  };
}
