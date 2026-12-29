import { eq, getTableColumns, inArray, sql, type SQL, type Column } from "drizzle-orm";
import { z } from "zod";
import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from "@/lib/constants";
import { getBookPreferences } from "@/db/book-preferences";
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
import { calculateQuickSplit, quickSplitInput } from "@/lib/quick-split";
import { createHash, randomBytes } from "node:crypto";

export async function exportBackup(userId: string, db = getDb(), joinedBooks?: unknown[]) {
  const { preferences, data } = await db.transaction(
    async (tx) => {
      const preferences = await getBookPreferences(userId, tx);
      const sharedExpenseComments = await tx.select().from(schema.sharedExpenseComments).where(eq(schema.sharedExpenseComments.ownerUserId, userId));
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
      const quickSplits = await tx.select().from(schema.quickSplits).where(eq(schema.quickSplits.userId, userId));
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
      const data = {
        sharedExpenseComments,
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
        quickSplits,
      };
      return { preferences, data };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  const archive = joinedBooks ?? (await getShareBook(userId)).joinedGroups;
  return JSON.parse(JSON.stringify({ format: "khata-backup", version: 2, preferences, createdAt: new Date().toISOString(), data, joinedBooks: archive })) as Backup;
}

/** Validate column shapes and every cross-book reference before any insert. */
export function validateBackup(payload: unknown) {
  const parsed = backupSchema.safeParse(payload);
  if (!parsed.success) throw new ValidationError("This is not a supported Khata backup.");
  const backup = parsed.data;
  // Backups made before recurring income existed have no direction; they are bills.
  for (const row of backup.data.recurringBills) if (row.direction == null) row.direction = "expense";
  const transactionIds = new Set(backup.data.transactions.map((row) => row.id));
  // Backups made before personal receipt details or budget spreading were introduced default cleanly.
  for (const row of backup.data.transactions) {
    if (row.refundOfId === undefined) {
      const match = row.source === "refund" && String(row.externalId).match(/^refund-(.+)-[a-f0-9]{8}$/);
      row.refundOfId = match && transactionIds.has(match[1]) ? match[1] : null;
    }
    if (row.bankLineKey === undefined) row.bankLineKey = null;
    if (row.bankLegacyKey === undefined) row.bankLegacyKey = null;
    if (row.bankBookedDate === undefined) row.bankBookedDate = null;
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
  const indexes = new Map(BACKUP_TABLES.map((table) => [table, new Set(backup.data[table].map((r) => String(r.id)))]));
  const ids = (table: (typeof BACKUP_TABLES)[number]) => indexes.get(table)!;
  const has = (table: (typeof BACKUP_TABLES)[number], value: unknown) => value == null || ids(table).has(String(value));
  const ensure = (valid: boolean, message: string) => {
    if (!valid) throw new ValidationError(message);
  };
  for (const row of backup.data.quickSplits) {
    const bill = row.bill as { title?: unknown; currency?: unknown; paidBy?: unknown; shares?: { name?: unknown }[]; items?: unknown } | null;
    const parsed = quickSplitInput.safeParse({ title: bill?.title, currency: bill?.currency, paidBy: bill?.paidBy, people: Array.isArray(bill?.shares) ? bill.shares.map((share) => share?.name) : [], items: Array.isArray(bill?.items) ? bill.items.map((item: { description?: unknown; amount?: unknown; people?: unknown } | null) => ({ description: item?.description, amount: item?.amount, people: item?.people })) : [] });
    if (!parsed.success) throw new ValidationError("Invalid quick split in backup.");
    row.bill = calculateQuickSplit(parsed.data);
  }
  const allIds = new Set<string>();
  for (const name of BACKUP_TABLES)
    for (const row of backup.data[name])
      if (row.id) {
        ensure(!allIds.has(String(row.id)), "Backup contains duplicate IDs.");
        allIds.add(String(row.id));
      }
  const purchases = new Map(backup.data.transactions.map((row) => [row.id, row]));
  for (const comment of backup.data.sharedExpenseComments) {
    ensure(has("sharedExpenses", comment.expenseId), "Comment points to a missing expense.");
  }
  for (const row of backup.data.transactions) {
    ensure(Number.isInteger(row.budgetMonths) && Number(row.budgetMonths) >= 1 && Number(row.budgetMonths) <= 24, "Invalid budget spread.");
    if (row.refundOfId != null) {
      const purchase = purchases.get(row.refundOfId);
      ensure(row.source === "refund" && row.type === "income" && purchase?.type === "expense", "Invalid refund reference.");
    }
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
  const postingsByJournal = Map.groupBy(backup.data.journalPostings, (p) => p.journalId);
  for (const row of backup.data.journalTransactions) {
    const postings = postingsByJournal.get(row.id) ?? [];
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
      schema.studentProfiles,
      schema.sinkingFunds,
      schema.workShifts,
      schema.pantryItems,
      schema.shoppingBasketItems,
      schema.groceryProductAliases,
      schema.quickSplits,
    ]) {
      const [existing] = await tx.select({ id: table.userId }).from(table).where(eq(table.userId, userId)).limit(1);
      if (existing) throw new ConflictError("Restore needs an empty book. Use a new account so existing records stay intact.");
    }
    const existingPeople = await tx.select().from(schema.people).where(eq(schema.people.userId, userId));
    if (existingPeople.some((p) => !p.isSelf || p.iban || p.paypal || p.linkedUserId || p.name !== "You")) throw new ConflictError("Restore needs a book without friends or personal payment details.");
    const [joined] = await tx
      .select({ groupId: schema.groupUserAccess.groupId })
      .from(schema.groupUserAccess)
      .where(eq(schema.groupUserAccess.userId, userId))
      .limit(1);
    if (joined) throw new ConflictError("Restore needs a book without joined groups.");
    const existingAccounts = await tx.select().from(schema.accounts).where(eq(schema.accounts.userId, userId));
    if (existingAccounts.some((a) => a.openingBalance !== 0)) throw new ConflictError("Restore needs a book without opening balances.");
    if ((existingAccounts.length && existingAccounts.length !== DEFAULT_ACCOUNTS.length) || existingAccounts.some((a) => a.currency || !DEFAULT_ACCOUNTS.some((d) => d.name === a.name && d.sortOrder === a.sortOrder))) {
      throw new ConflictError("Restore would replace customized accounts. Choose an empty book.");
    }
    const existingCategories = await tx.select().from(schema.categories).where(eq(schema.categories.userId, userId));
    if ((existingCategories.length && existingCategories.length !== DEFAULT_CATEGORIES.length) || existingCategories.some((c) => !DEFAULT_CATEGORIES.some((d) => d.name === c.name && d.kind === c.kind && d.color === c.color && d.sortOrder === c.sortOrder))) {
      throw new ConflictError("Restore would replace customized categories. Choose an empty book.");
    }
    if (!backup.preferences) throw new ValidationError("Select the original book currency before restoring this older backup.");
    await tx.insert(schema.bookPreferences).values({ userId, ...backup.preferences })
      .onConflictDoUpdate({ target: schema.bookPreferences.userId, set: { ...backup.preferences, updatedAt: new Date() } });
    await tx.execute(sql`SET LOCAL khata.restore = 'on'`);
    await tx.delete(schema.people).where(eq(schema.people.userId, userId));
    await tx.delete(schema.accounts).where(eq(schema.accounts.userId, userId));
    await tx.delete(schema.categories).where(eq(schema.categories.userId, userId));
    // Insert purchases before their refunds across batch boundaries.
    backup.data.transactions.sort((a, b) => Number(a.refundOfId != null) - Number(b.refundOfId != null));
    for (const name of BACKUP_TABLES) {
      const table = schema[name];
      const columns: Record<string, Column> = getTableColumns(table);
      const keys = Object.keys(columns);
      let batch: SQL[] = [];
      const flush = async () => {
        if (!batch.length) return;
        const names = keys.map((key) => sql.identifier(columns[key].name));
        await tx.execute(sql`INSERT INTO ${table} (${sql.join(names, sql`, `)}) VALUES ${sql.join(batch, sql`, `)}`);
        batch = [];
      };
      for (const source of backup.data[name]) {
        const row = { ...source };
        // Restoring must not reactivate a capability from a different account or backup.
        if (name === "quickSplits") row.tokenHash = createHash("sha256").update(randomBytes(32)).digest("hex");
        for (const key of Object.keys(row)) {
          if (key === "userId" || key === "ownerUserId") row[key] = userId;
          else if (["authorUserId", "linkedUserId", "actorUserId", "createdByUserId", "updatedByUserId"].includes(key)) row[key] = null;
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
          if (typeof row.externalId === "string") {
            if (source.accountId && row.externalId.startsWith(`bank:${source.accountId}:`)) {
              row.externalId = row.externalId.replace(`bank:${source.accountId}:`, `bank:${remap(source.accountId)}:`);
            } else if (row.source === "recurring") {
              row.externalId = row.externalId.replace(/^bill-(.+)-(\d+)$/, (_, id, version) => `bill-${remap(id)}-${version}`);
            }
          }
          row.accountId = null;
          row.destinationAccountId = null;
        }
        const values = keys.map((key) => sql`${columns[key].dataType === "json" && row[key] != null ? JSON.stringify(row[key]) : row[key]}`);
        batch.push(sql`(${sql.join(values, sql`, `)})`);
        if (batch.length >= 200) await flush();
      }
      await flush();
    }
  });
  return { restored: true, joinedBooksArchived: backup.joinedBooks?.length ?? 0 };
}
