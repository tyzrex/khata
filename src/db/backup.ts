import { eq, getTableColumns, inArray, sql, type SQL, type Column } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { getShareBook } from "@/db/shares";
import { backupSchema, BACKUP_TABLES, type Backup } from "@/lib/backup-schema";
import { ConflictError, ValidationError } from "@/server/errors";
import { expenseItemsSchema, validateExpenseItems } from "@/lib/itemized-split";
import { validateExpensePayers } from "@/lib/split";
import { dateSchema, MAX_AMOUNT } from "@/lib/schemas";
import { transactionReceiptDataSchema } from "@/lib/receipt-parser";
import { toPaisa } from "@/lib/money";

export async function exportBackup(userId: string, db = getDb(), joinedBooks?: unknown[]) {
  const data = await db.transaction(
    async (tx) => {
      const accounts = await tx.select().from(schema.accounts).where(eq(schema.accounts.userId, userId));
      const categories = await tx.select().from(schema.categories).where(eq(schema.categories.userId, userId));
      const transactions = await tx.select().from(schema.transactions).where(eq(schema.transactions.userId, userId));
      const people = await tx.select().from(schema.people).where(eq(schema.people.userId, userId));
      const groups = await tx.select().from(schema.groups).where(eq(schema.groups.userId, userId));
      const sharedExpenses = await tx.select().from(schema.sharedExpenses).where(eq(schema.sharedExpenses.userId, userId));
      const settlements = await tx.select().from(schema.settlements).where(eq(schema.settlements.userId, userId));
      const sharedExpenseRevisions = await tx.select().from(schema.sharedExpenseRevisions).where(eq(schema.sharedExpenseRevisions.ownerUserId, userId));
      const journalTransactions = await tx.select().from(schema.journalTransactions).where(eq(schema.journalTransactions.userId, userId));
      const budgets = await tx.select().from(schema.budgets).where(eq(schema.budgets.userId, userId));
      const recurringBills = await tx.select().from(schema.recurringBills).where(eq(schema.recurringBills.userId, userId));
      const studentProfiles = await tx.select().from(schema.studentProfiles).where(eq(schema.studentProfiles.userId, userId));
      const sinkingFunds = await tx.select().from(schema.sinkingFunds).where(eq(schema.sinkingFunds.userId, userId));
      const workShifts = await tx.select().from(schema.workShifts).where(eq(schema.workShifts.userId, userId));
      const pantryItems = await tx.select().from(schema.pantryItems).where(eq(schema.pantryItems.userId, userId));
      const shoppingBasketItems = await tx.select().from(schema.shoppingBasketItems).where(eq(schema.shoppingBasketItems.userId, userId));
      const groceryProductAliases = await tx.select().from(schema.groceryProductAliases).where(eq(schema.groceryProductAliases.userId, userId));
      const groupMembers = groups.length
        ? await tx
            .select()
            .from(schema.groupMembers)
            .where(
              inArray(
                schema.groupMembers.groupId,
                groups.map((g) => g.id),
              ),
            )
        : [];
      const sharedSplits = sharedExpenses.length
        ? await tx
            .select()
            .from(schema.sharedSplits)
            .where(
              inArray(
                schema.sharedSplits.expenseId,
                sharedExpenses.map((e) => e.id),
              ),
            )
        : [];
      const expenseTransactions = sharedExpenses.length
        ? await tx
            .select()
            .from(schema.expenseTransactions)
            .where(
              inArray(
                schema.expenseTransactions.expenseId,
                sharedExpenses.map((e) => e.id),
              ),
            )
        : [];
      const journalPostings = journalTransactions.length
        ? await tx
            .select()
            .from(schema.journalPostings)
            .where(
              inArray(
                schema.journalPostings.journalId,
                journalTransactions.map((j) => j.id),
              ),
            )
        : [];
      return {
        accounts,
        categories,
        transactions,
        people,
        groups,
        groupMembers,
        sharedExpenses,
        sharedSplits,
        expenseTransactions,
        settlements,
        sharedExpenseRevisions,
        journalTransactions,
        journalPostings,
        budgets,
        recurringBills,
        studentProfiles,
        sinkingFunds,
        workShifts,
        pantryItems,
        shoppingBasketItems,
        groceryProductAliases,
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  const archive = joinedBooks ?? (await getShareBook(userId)).joinedGroups;
  return JSON.parse(JSON.stringify({ format: "khata-backup", version: 1, createdAt: new Date().toISOString(), data, joinedBooks: archive })) as Backup;
}

/** Validate column shapes and every cross-book reference before any insert. */
export function validateBackup(payload: unknown) {
  const parsed = backupSchema.safeParse(payload);
  if (!parsed.success) throw new ValidationError("This is not a supported Khata backup.");
  const backup = parsed.data;
  // Backups made before recurring income existed have no direction; they are bills.
  for (const row of backup.data.recurringBills) if (row.direction == null) row.direction = "expense";
  // Backups made before personal receipt details or budget spreading were introduced default cleanly.
  for (const row of backup.data.transactions) {
    if (row.receiptData === undefined) row.receiptData = null;
    if (row.budgetMonths === undefined) row.budgetMonths = 1;
  }
  for (const row of backup.data.accounts) {
    if (row.currency === undefined) row.currency = null;
  }
  for (const row of backup.data.budgets) {
    if (row.spanMonths === undefined) row.spanMonths = 1;
  }
  for (const name of BACKUP_TABLES) {
    const columns = getTableColumns(schema[name]);
    const shape: Record<string, z.ZodType> = {};
    for (const [key, c] of Object.entries(columns)) {
      let field: z.ZodType =
        c.dataType === "number"
          ? z.number().finite()
          : c.dataType === "boolean"
            ? z.boolean()
            : c.dataType === "date"
              ? z.iso.datetime()
              : c.dataType === "json"
                ? z.unknown()
                : c.columnType === "PgDateString"
                  ? dateSchema
                  : z.string().max(100000);
      if (!c.notNull) field = field.nullable();
      shape[key] = field;
    }
    const validator = z.object(shape).strict();
    backup.data[name] = backup.data[name].map((row) => {
      const result = validator.safeParse(row);
      if (!result.success) throw new ValidationError(`Invalid ${name} row in backup: ${result.error.issues[0]?.message}`);
      return result.data;
    });
  }
  const ids = (table: (typeof BACKUP_TABLES)[number]) => new Set(backup.data[table].map((r) => String(r.id)));
  const has = (table: (typeof BACKUP_TABLES)[number], value: unknown) => value == null || ids(table).has(String(value));
  const ensure = (valid: boolean, message: string) => {
    if (!valid) throw new ValidationError(message);
  };
  const allIds = new Set<string>();
  for (const name of BACKUP_TABLES)
    for (const row of backup.data[name])
      if (row.id) {
        ensure(!allIds.has(String(row.id)), "Backup contains duplicate IDs.");
        allIds.add(String(row.id));
      }
  for (const row of backup.data.transactions) {
    if (row.receiptData != null) {
      const receipt = transactionReceiptDataSchema.safeParse(row.receiptData);
      ensure(receipt.success, "A transaction has invalid receipt items.");
      if (receipt.success) row.receiptData = receipt.data;
    }
    ensure(
      backup.data.accounts.some((a) => a.name === row.account),
      "A transaction account is missing.",
    );
    ensure(
      row.destinationAccount == null || backup.data.accounts.some((a) => a.name === row.destinationAccount && a.name !== row.account),
      "A transfer destination is invalid.",
    );
    ensure(Number(row.amount) > 0 && ["income", "expense", "transfer"].includes(String(row.type)), "Invalid transaction amount or type.");
    ensure(row.destinationAccount == null || row.type === "transfer", "Only transfers can have a destination.");
  }
  ensure(backup.data.people.filter((p) => p.isSelf).length <= 1, "Backup contains more than one self person.");
  for (const row of backup.data.groupMembers) ensure(has("groups", row.groupId) && has("people", row.personId), "Group member reference is missing.");
  for (const row of backup.data.sharedExpenses) {
    ensure(has("groups", row.groupId) && has("people", row.paidById), "Shared expense reference is missing.");
    const splits = backup.data.sharedSplits.filter((s) => s.expenseId === row.id);
    ensure(
      Number(row.amount) > 0 && splits.length > 0 && splits.reduce((s, r) => s + toPaisa(Number(r.amount)), 0) === toPaisa(Number(row.amount)),
      "Shared expense splits do not match the total.",
    );
  }
  for (const row of backup.data.sharedSplits)
    ensure(has("sharedExpenses", row.expenseId) && has("people", row.personId) && Number(row.amount) >= 0, "Invalid split reference or amount.");
  for (const row of backup.data.expenseTransactions)
    ensure(has("sharedExpenses", row.expenseId) && has("transactions", row.transactionId), "Expense bank link is missing.");
  for (const row of backup.data.settlements)
    ensure(
      has("groups", row.groupId) &&
        has("people", row.fromPersonId) &&
        has("people", row.toPersonId) &&
        has("transactions", row.transactionId) &&
        row.fromPersonId !== row.toPersonId &&
        Number(row.amount) > 0,
      "Invalid settlement.",
    );
  for (const row of backup.data.journalPostings) ensure(has("journalTransactions", row.journalId), "Journal reference is missing.");
  for (const row of backup.data.journalTransactions) {
    const postings = backup.data.journalPostings.filter((p) => p.journalId === row.id);
    ensure(postings.length >= 2 && postings.reduce((s, p) => s + toPaisa(Number(p.amount)), 0) === 0, "Journal is not balanced.");
  }
  for (const row of backup.data.accounts) ensure(Math.abs(Number(row.openingBalance)) <= MAX_AMOUNT, "Invalid opening balance.");
  for (const row of backup.data.budgets) ensure(String(row.month).endsWith("-01") && Number(row.amount) > 0 && Number(row.amount) <= MAX_AMOUNT, "Invalid budget.");
  for (const row of backup.data.sharedExpenses) if (row.items !== null) {
    const items = expenseItemsSchema.safeParse(row.items);
    ensure(items.success, "Invalid receipt items in backup.");
    if (items.success) {
      try { validateExpenseItems(items.data, Number(row.amount), backup.data.sharedSplits.filter((s) => s.expenseId === row.id).map((s) => ({ personId: String(s.personId), amount: Number(s.amount) }))); }
      catch { throw new ValidationError("Receipt items do not match expense splits."); }
    }
  }
  for (const row of backup.data.sharedExpenses) if (row.payers !== null) {
    const payers = z.array(z.object({ personId: z.string().min(1), amount: z.number().finite().positive().max(MAX_AMOUNT) })).min(1).safeParse(row.payers);
    ensure(payers.success, "Invalid expense payers in backup.");
    if (payers.success) {
      try { validateExpensePayers(payers.data, Number(row.amount)); }
      catch { throw new ValidationError("Expense payers do not add up to the total."); }
    }
  }
  for (const row of backup.data.sharedExpenseRevisions) {
    const snapshot = z.object({ description: z.string(), amount: z.number().finite(), date: dateSchema, paidByName: z.string(), splitMode: z.string(), note: z.string() }).safeParse(row.snapshot);
    ensure(snapshot.success, "Invalid expense revision snapshot.");
  }
  for (const row of backup.data.recurringBills)
    ensure(
      ["income", "expense"].includes(String(row.direction)) &&
        ["weekly", "monthly", "quarterly", "semiannual", "yearly"].includes(String(row.cadence)) &&
        Number(row.amount) > 0 &&
        Number(row.amount) <= MAX_AMOUNT &&
        Number(row.anchorDay) >= 1 &&
        Number(row.anchorDay) <= 31 &&
        backup.data.accounts.some((a) => a.name === row.account),
      "Invalid recurring entry.",
    );
  for (const row of backup.data.workShifts)
    ensure(has("transactions", row.loggedTransactionId), "A work shift links to a missing transaction.");
  return backup;
}

/** Restore to an empty book, remapping IDs so backups never take ownership of others' rows. */
export async function restoreBackup(userId: string, payload: unknown, db = getDb()) {
  const backup = validateBackup(payload);
  const mapping = new Map<string, string>();
  const remap = (id: unknown) => {
    if (id == null) return null;
    const key = String(id);
    if (!mapping.has(key)) mapping.set(key, crypto.randomUUID());
    return mapping.get(key)!;
  };
  for (const name of BACKUP_TABLES) for (const row of backup.data[name]) if (row.id) remap(row.id);
  const remapDetails = (value: unknown, key = ""): unknown => {
    if (Array.isArray(value)) return value.map((item) => remapDetails(item, key));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remapDetails(v, k)]));
    if (typeof value === "string" && (key === "personId" || key === "paidById" || key === "transactionId")) return remap(value);
    return value;
  };
  await db.transaction(async (tx) => {
    // Serialize against concurrent restores. The user lock also serializes FK inserts
    // while emptiness is checked and defaults are replaced.
    await tx.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.id, userId)).for("update");
    for (const table of [
      schema.transactions,
      schema.sharedExpenses,
      schema.settlements,
      schema.groups,
      schema.journalTransactions,
      schema.budgets,
      schema.recurringBills,
    ]) {
      const [existing] = await tx.select({ id: table.id }).from(table).where(eq(table.userId, userId)).limit(1);
      if (existing) throw new ConflictError("Restore needs an empty book. Use a new account so existing records stay intact.");
    }
    const existingPeople = await tx.select().from(schema.people).where(eq(schema.people.userId, userId));
    if (existingPeople.some((p) => !p.isSelf)) throw new ConflictError("Restore needs a book without existing friends.");
    const [joined] = await tx
      .select({ groupId: schema.groupUserAccess.groupId })
      .from(schema.groupUserAccess)
      .where(eq(schema.groupUserAccess.userId, userId))
      .limit(1);
    if (joined) throw new ConflictError("Restore needs a book without joined groups.");
    const existingAccounts = await tx.select().from(schema.accounts).where(eq(schema.accounts.userId, userId));
    if (existingAccounts.some((a) => a.openingBalance !== 0)) throw new ConflictError("Restore needs a book without opening balances.");
    await tx.execute(sql`SET LOCAL khata.restore = 'on'`);
    await tx.delete(schema.people).where(eq(schema.people.userId, userId));
    await tx.delete(schema.accounts).where(eq(schema.accounts.userId, userId));
    await tx.delete(schema.categories).where(eq(schema.categories.userId, userId));
    await tx.delete(schema.studentProfiles).where(eq(schema.studentProfiles.userId, userId));
    await tx.delete(schema.sinkingFunds).where(eq(schema.sinkingFunds.userId, userId));
    await tx.delete(schema.workShifts).where(eq(schema.workShifts.userId, userId));
    await tx.delete(schema.pantryItems).where(eq(schema.pantryItems.userId, userId));
    await tx.delete(schema.shoppingBasketItems).where(eq(schema.shoppingBasketItems.userId, userId));
    await tx.delete(schema.groceryProductAliases).where(eq(schema.groceryProductAliases.userId, userId));
    for (const name of BACKUP_TABLES) {
      const table = schema[name];
      const columns: Record<string, Column> = getTableColumns(table);
      for (const source of backup.data[name]) {
        const row = { ...source };
        for (const key of Object.keys(row)) {
          if (key === "userId" || key === "ownerUserId") row[key] = userId;
          else if (["linkedUserId", "actorUserId", "createdByUserId", "updatedByUserId"].includes(key)) row[key] = null;
          else if (key === "id" || (key.endsWith("Id") && key !== "externalId")) row[key] = remap(row[key]);
        }
        if (name === "journalPostings" && /^(asset|receivable|payable):/.test(String(row.accountKey))) {
          const [kind, ...rest] = String(row.accountKey).split(":");
          row.accountKey = `${kind}:${remap(rest.join(":"))}`;
        }
        if (name === "journalTransactions" && /^(shared-expense|settlement):/.test(String(source.sourceId))) {
          const [kind, ...rest] = String(source.sourceId).split(":");
          row.sourceId = `${kind}:${remap(rest.join(":"))}`;
        }
        if (name === "sharedExpenseRevisions") row.snapshot = remapDetails(row.snapshot);
        if (name === "sharedExpenses" && row.items) row.items = remapDetails(row.items);
        if (name === "sharedExpenses" && row.payers) row.payers = remapDetails(row.payers);
        // Account IDs are resolved from names by the trigger, within the new book.
        if (name === "transactions") {
          row.accountId = null;
          row.destinationAccountId = null;
        }
        const keys = Object.keys(row);
        const values: SQL[] = keys.map((key) => sql`${columns[key].dataType === "json" ? JSON.stringify(row[key]) : row[key]}`);
        await tx.execute(
          sql`INSERT INTO ${table} (${sql.join(
            keys.map((key) => sql.identifier(columns[key].name)),
            sql`, `,
          )}) VALUES (${sql.join(values, sql`, `)})`,
        );
      }
    }
  });
  return { restored: true, joinedBooksArchived: backup.joinedBooks?.length ?? 0 };
}
