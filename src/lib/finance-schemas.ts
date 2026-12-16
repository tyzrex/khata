import { z } from "zod";
import { accountNameSchema, dateSchema, moneySchema } from "@/lib/schemas";

const id = z.string().min(1).max(200);
const cadenceSchema = z.enum(["weekly", "monthly", "quarterly", "semiannual", "yearly"]);
const monthFirstSchema = dateSchema.refine((d) => d.endsWith("-01"), "Choose the first day of a month");
const nonNegativeMoney = z.coerce.number().min(0).max(9_999_999_999.99);

export const financeActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("budget"),
    category: z.string().trim().min(1).max(80),
    month: monthFirstSchema,
    amount: moneySchema,
    spanMonths: z.coerce.number().int().min(1).max(12).optional(),
  }),
  z.object({ action: z.literal("removeBudget"), id }),
  z.object({
    action: z.literal("copyBudgets"),
    fromMonth: monthFirstSchema,
    toMonth: monthFirstSchema,
  }),
  z.object({
    action: z.literal("bill"),
    description: z.string().trim().min(1).max(160),
    account: accountNameSchema,
    category: z.string().trim().min(1).max(80),
    amount: moneySchema,
    /** Older clients omit this; existing recurring rows are expenses. */
    direction: z.enum(["income", "expense"]).default("expense"),
    nextDate: dateSchema,
    cadence: cadenceSchema,
  }),
  z.object({
    action: z.literal("editBill"),
    id,
    description: z.string().trim().min(1).max(160),
    account: accountNameSchema,
    category: z.string().trim().min(1).max(80),
    amount: moneySchema,
    direction: z.enum(["income", "expense"]).default("expense"),
    nextDate: dateSchema,
    cadence: cadenceSchema,
  }),
  z.object({ action: z.literal("removeBill"), id }),
  z.object({ action: z.literal("payBill"), id, version: z.number().int().positive() }),
  z.object({ action: z.literal("reconcile"), id, reviewed: z.boolean(), updatedAt: z.iso.datetime() }),
  z.object({
    action: z.literal("saveStudentProfile"),
    sperrkontoProvider: z.string().trim().min(1).max(80).default("Expatrio"),
    sperrkontoBalance: nonNegativeMoney,
    sperrkontoMonthlyPayout: nonNegativeMoney,
    sperrkontoPayoutDay: z.coerce.number().int().min(1).max(31).default(1),
    visaRenewalDate: dateSchema.nullable().optional(),
    jobEmployer: z.string().trim().max(120).default(""),
    jobHourlyRate: nonNegativeMoney.default(13.9),
    jobMonthlyCap: nonNegativeMoney.default(556),
    jobAnnualDayLimit: z.coerce.number().int().min(1).max(365).default(140),
  }),
  z.object({
    action: z.literal("recordSperrkontoPayout"),
    account: accountNameSchema,
    category: z.string().trim().min(1).max(80).optional(),
    date: dateSchema.optional(),
    amount: moneySchema.optional(),
  }),
  z.object({
    action: z.literal("saveSinkingFund"),
    id: id.optional(),
    name: z.string().trim().min(1).max(120),
    targetAmount: moneySchema,
    savedAmount: nonNegativeMoney.default(0),
    dueDate: dateSchema,
    cadenceMonths: z.coerce.number().int().min(0).max(24).default(0),
    note: z.string().trim().max(240).default(""),
  }),
  z.object({
    action: z.literal("contributeSinkingFund"),
    id,
    delta: z.coerce.number().min(-9_999_999).max(9_999_999),
  }),
  z.object({ action: z.literal("advanceSinkingFund"), id }),
  z.object({ action: z.literal("removeSinkingFund"), id }),
  z.object({
    action: z.literal("addWorkShift"),
    date: dateSchema,
    employer: z.string().trim().min(1).max(120),
    hours: z.coerce.number().positive().max(24),
    hourlyRate: nonNegativeMoney,
    dayType: z.enum(["half", "full", "exempt"]),
    note: z.string().trim().max(240).default(""),
    logToLedger: z.boolean().optional().default(false),
    account: accountNameSchema.optional(),
    category: z.string().trim().min(1).max(80).optional(),
  }),
  z.object({
    action: z.literal("logShiftToLedger"),
    id,
    account: accountNameSchema,
    category: z.string().trim().min(1).max(80).default("Salary"),
  }),
  z.object({ action: z.literal("removeWorkShift"), id }),
]);
export type FinanceAction = z.infer<typeof financeActionSchema>;
