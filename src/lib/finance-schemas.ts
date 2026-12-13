import { z } from "zod";
import { accountNameSchema, dateSchema, moneySchema } from "@/lib/schemas";
const id = z.string().min(1).max(200);
export const financeActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("budget"),
    category: z.string().trim().min(1).max(80),
    month: dateSchema.refine((d) => d.endsWith("-01"), "Choose the first day of a month"),
    amount: moneySchema,
    spanMonths: z.coerce.number().int().min(1).max(12).optional(),
  }),
  z.object({ action: z.literal("removeBudget"), id }),
  z.object({
    action: z.literal("bill"),
    description: z.string().trim().min(1).max(160),
    account: accountNameSchema,
    category: z.string().trim().min(1).max(80),
    amount: moneySchema,
    /** Older clients omit this; existing recurring rows are expenses. */
    direction: z.enum(["income", "expense"]).default("expense"),
    nextDate: dateSchema,
    cadence: z.enum(["weekly", "monthly", "yearly"]),
  }),
  z.object({ action: z.literal("removeBill"), id }),
  z.object({ action: z.literal("payBill"), id, version: z.number().int().positive() }),
  z.object({ action: z.literal("reconcile"), id, reviewed: z.boolean(), updatedAt: z.iso.datetime() }),
]);
export type FinanceAction = z.infer<typeof financeActionSchema>;
