import { z } from "zod";
export const CORE_BACKUP_TABLES = [
  "accounts",
  "categories",
  "transactions",
  "people",
  "groups",
  "groupMembers",
  "sharedExpenses",
  "sharedSplits",
  "expenseTransactions",
  "settlements",
  "sharedExpenseRevisions",
  "journalTransactions",
  "journalPostings",
  "budgets",
  "recurringBills",
] as const;

export const OPTIONAL_BACKUP_TABLES = [
  "studentProfiles",
  "sinkingFunds",
  "workShifts",
  "pantryItems",
  "shoppingBasketItems",
  "groceryProductAliases",
] as const;

export const BACKUP_TABLES = [...CORE_BACKUP_TABLES, ...OPTIONAL_BACKUP_TABLES] as const;
const row = z.record(z.string(), z.unknown());

const dataShape = {
  ...(Object.fromEntries(CORE_BACKUP_TABLES.map((key) => [key, z.array(row).max(50000)])) as Record<
    (typeof CORE_BACKUP_TABLES)[number],
    z.ZodArray<typeof row>
  >),
  ...(Object.fromEntries(OPTIONAL_BACKUP_TABLES.map((key) => [key, z.array(row).max(50000).optional().default([])])) as Record<
    (typeof OPTIONAL_BACKUP_TABLES)[number],
    z.ZodDefault<z.ZodOptional<z.ZodArray<typeof row>>>
  >),
};

export const backupSchema = z
  .object({
    format: z.literal("khata-backup"),
    version: z.literal(1),
    createdAt: z.iso.datetime(),
    data: z.object(dataShape).strict(),
    // A readable archive of joined books. Restoring it cannot grant membership.
    joinedBooks: z.array(z.unknown()).optional(),
  })
  .strict();
export type Backup = z.infer<typeof backupSchema>;
