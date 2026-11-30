import { z } from "zod";
export const BACKUP_TABLES = [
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
const row = z.record(z.string(), z.unknown());
export const backupSchema = z
  .object({
    format: z.literal("khata-backup"),
    version: z.literal(1),
    createdAt: z.iso.datetime(),
    data: z
      .object(Object.fromEntries(BACKUP_TABLES.map((key) => [key, z.array(row).max(50000)])) as Record<(typeof BACKUP_TABLES)[number], z.ZodArray<typeof row>>)
      .strict(),
    // A readable archive of joined books. Restoring it cannot grant membership.
    joinedBooks: z.array(z.unknown()).optional(),
  })
  .strict();
export type Backup = z.infer<typeof backupSchema>;
