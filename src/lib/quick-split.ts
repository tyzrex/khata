import { z } from "zod";
import { buildSplits } from "@/lib/split";

const person = z.string().trim().min(1).max(80);
export const quickSplitInput = z.object({
  title: z.string().trim().min(1).max(160),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/).transform((value) => value.toUpperCase()),
  people: z.array(person).min(1).max(40),
  paidBy: person,
  items: z.array(z.object({
    description: z.string().trim().min(1).max(160),
    amount: z.number().finite().positive().max(10_000_000).refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 0.00001, "Use at most two decimal places."),
    people: z.array(person).min(1).max(40),
  }).strict()).min(1).max(50),
}).strict().superRefine((bill, ctx) => {
  const names = new Set(bill.people.map((name) => name.toLocaleLowerCase()));
  if (names.size !== bill.people.length) ctx.addIssue({ code: "custom", path: ["people"], message: "Names must be unique." });
  if (!bill.people.includes(bill.paidBy)) ctx.addIssue({ code: "custom", path: ["paidBy"], message: "Choose a payer from the people listed." });
  for (const [index, item] of bill.items.entries()) {
    if (new Set(item.people).size !== item.people.length || item.people.some((name) => !bill.people.includes(name))) {
      ctx.addIssue({ code: "custom", path: ["items", index, "people"], message: "Choose each person at most once from the people listed." });
    }
  }
});
export type QuickSplitInput = z.infer<typeof quickSplitInput>;

export function calculateQuickSplit(input: QuickSplitInput) {
  const totals = new Map(input.people.map((name) => [name, 0]));
  const items = input.items.map((item) => {
    const splits = buildSplits({ mode: "equal", total: item.amount, paidById: input.paidBy, participants: item.people.map((name) => ({ personId: name })) });
    for (const split of splits) totals.set(split.personId, totals.get(split.personId)! + Math.round(split.amount * 100));
    return { ...item, amount: Math.round(item.amount * 100) / 100, splits: splits.map((split) => ({ name: split.personId, amount: split.amount })) };
  });
  const shares = input.people.map((name) => ({ name, amount: totals.get(name)! / 100 }));
  return { title: input.title, currency: input.currency, paidBy: input.paidBy, items, shares, total: shares.reduce((sum, share) => sum + Math.round(share.amount * 100), 0) / 100 };
}
export type QuickSplitResult = ReturnType<typeof calculateQuickSplit>;
