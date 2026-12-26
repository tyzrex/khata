import { afterAll, beforeAll, expect, test } from "bun:test";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { and, eq } from "drizzle-orm";
import { manualTransactionSchemaFor } from "../src/lib/schemas";
import { DEFAULT_BOOK_PREFERENCES } from "../src/lib/localization";

const url = process.env.KHATA_TEST_DATABASE_URL;
if (!url) {
  test.skip("Set KHATA_TEST_DATABASE_URL to disposable Postgres", () => {});
} else {
  process.env.DATABASE_URL = url;
  const { getDb, getPool } = await import("../src/db/client");
  const { user, transactions, workShifts, groups, people } = await import("../src/db/schema");
  const { purgeUserData } = await import("../src/db/purge-user");
  const ledger = await import("../src/db/ledger");
  const { exportBackup, restoreBackup } = await import("../src/db/backup");
  const { getBookPreferences, updateBookPreferences } = await import("../src/db/book-preferences");
  const { createGroupInvite, getInviteByToken, acceptInvite } = await import("../src/db/invites");
  const { takeSharedLimit } = await import("../src/db/request-limits");
  const db = getDb();
  const ids = Array.from({ length: 12 }, () => crypto.randomUUID());
  const [owner, target, occupied, csv, host, guest, large, largeTarget, fx, imported, reconciled, restoredMatch] = ids;
  const entry = manualTransactionSchemaFor("EUR").parse({
    date: "2026-12-01", amount: 120, type: "expense", category: "Food", account: "Cash", merchant: "Shop", budgetMonths: 3,
  });
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(user).values(ids.map((id) => ({ id, name: "Test", email: id + "@example.test" })));
  });
  afterAll(async () => {
    for (const id of ids) {
      await purgeUserData(id);
      await db.delete(user).where(eq(user.id, id));
    }
    await getPool().end();
  });

  test("stale edits, racing refunds, retry, restore and currency lock", async () => {
    const prefs = { ...DEFAULT_BOOK_PREFERENCES, timezone: "Asia/Kathmandu" };
    await updateBookPreferences(owner, prefs);
    const purchase = await ledger.createTransaction(owner, entry);
    expect(purchase.budgetMonths).toBe(3);
    await expect(ledger.updateTransaction(owner, purchase.id, { ...entry, expectedUpdatedAt: "2000-01-01T00:00:00.000Z" })).rejects.toThrow();
    await expect(updateBookPreferences(owner, { ...prefs, currency: "USD" })).rejects.toThrow();
    const results = await Promise.all(["a", "b"].map((requestId) => ledger.refundTransaction(owner, purchase.id, { amount: 80, requestId })));
    expect(results.filter((item) => item === "exceeds_original")).toHaveLength(1);
    const winner = results[0] === "exceeds_original" ? 1 : 0;
    expect(await ledger.refundTransaction(owner, purchase.id, { amount: 80, requestId: winner ? "b" : "a" })).toEqual(results[winner]);
    await expect(ledger.deleteTransaction(owner, purchase.id)).rejects.toThrow();
    const backup = await exportBackup(owner);
    await db.insert(workShifts).values({ id: crypto.randomUUID(), userId: occupied, date: entry.date, employer: "Shop", hours: 2, hourlyRate: 15, grossAmount: 30 });
    await expect(restoreBackup(occupied, backup)).rejects.toThrow(/empty book/);
    await restoreBackup(target, backup);
    expect(await getBookPreferences(target)).toEqual(prefs);
    const restored = await ledger.listTransactions(target);
    const original = restored.find((row) => row.type === "expense")!;
    expect(restored.find((row) => row.type === "income")?.refundOfId).toBe(original.id);
    expect(await ledger.refundTransaction(target, original.id, { amount: 41 })).toBe("exceeds_original");
    expect(await ledger.refundTransaction(target, original.id)).toMatchObject({ amount: 40 });
  });

  test("CSV duplicates preserve manual edits, separate accounts and roll back stale batches", async () => {
    const line = { ...entry, source: "csv", externalId: "csv-line" };
    const load = (account: string) => ledger.importTransactions(csv, { transactions: [{ ...line, account }] });
    expect((await load("Cash")).created).toBe(1);
    expect((await load("PayPal")).created).toBe(1);
    const rows = await ledger.listTransactions(csv);
    await ledger.changeEntries(csv, rows, { action: "spread", budgetMonths: 6 });
    await expect(ledger.changeEntries(csv, rows, { action: "delete" })).rejects.toThrow();
    expect((await load("Cash")).unchanged).toBe(1);
    const after = await ledger.listTransactions(csv);
    expect(after.map((row) => row.budgetMonths)).toEqual([6, 6]);
    await ledger.changeEntries(csv, after, { action: "delete" });
    expect(await ledger.listTransactions(csv)).toHaveLength(0);
  });

  test("matching a statement preserves the original and its retry key across a backup", async () => {
    const saved = await ledger.createTransaction(reconciled, { ...entry, note: "Keep this note" }, "original");
    const line = {
      ...entry, date: "2026-12-03", merchant: "Shop card payment", source: "csv",
      externalId: "csv-id-statement-42", legacyExternalId: "csv-old-42",
    };
    const match = { entryId: saved.id, updatedAt: saved.updatedAt };

    await expect(ledger.importTransactions(reconciled, { transactions: [
      { ...line, amount: 140, match },
    ] })).rejects.toThrow(/no longer fits/);

    const linked = await ledger.importTransactions(reconciled, { transactions: [{ ...line, match }] });
    expect(linked.matched).toBe(1);
    expect(linked.created).toBe(0);
    expect((await ledger.createTransaction(reconciled, entry, "original")).id).toBe(saved.id);
    expect((await ledger.importTransactions(reconciled, { transactions: [{ ...line, match }] })).unchanged).toBe(1);
    const [reviewed] = await ledger.listTransactions(reconciled);
    expect(reviewed).toMatchObject({
      id: saved.id, merchant: "Shop", note: "Keep this note", date: entry.date,
      bankBookedDate: line.date, budgetMonths: 3, bankLineKey: line.externalId,
    });
    expect((await ledger.listTransactions(reconciled)).length).toBe(1);
    await restoreBackup(restoredMatch, await exportBackup(reconciled));
    expect((await ledger.importTransactions(restoredMatch, { transactions: [{ ...line, externalId: "csv-old-42" }] })).unchanged).toBe(1);
  });

  test("targeted invitations conceal the address and require verification, then reuse the same friend", async () => {
    const email = guest + "@example.test";
    const groupIds = [crypto.randomUUID(), crypto.randomUUID()];
    await db.insert(groups).values(groupIds.map((id) => ({ id, name: id, userId: host })));
    const invite = await createGroupInvite(host, groupIds[0], { email });
    expect(JSON.stringify(await getInviteByToken(invite.token))).not.toContain(email);
    await expect(acceptInvite(guest, invite.token)).rejects.toThrow(/Verify/);
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, guest));
    await acceptInvite(guest, invite.token);
    await acceptInvite(guest, (await createGroupInvite(host, groupIds[1], {})).token);
    expect(await db.select().from(people).where(and(eq(people.userId, host), eq(people.linkedUserId, guest)))).toHaveLength(1);
  });

  test("concurrent rate limiting across server instances", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => takeSharedLimit("test", host, 3, 60_000)));
    expect(results.filter((result) => result.ok)).toHaveLength(3);
  });

  test("JSON preserves budget months and the last foreign refund settles the exact remaining cents", async () => {
    const foreign = manualTransactionSchemaFor("EUR").parse({ ...entry, currency: "USD", foreignAmount: 3, fxRate: 0.925 });
    const purchase = await ledger.createTransaction(fx, foreign);
    const edited = await ledger.updateTransaction(fx, purchase.id, { ...foreign, expectedUpdatedAt: purchase.updatedAt, budgetMonths: 5 });
    expect(edited?.budgetMonths).toBe(5);
    expect((await ledger.importTransactions(imported, await ledger.exportTransactions(fx))).created).toBe(1);
    expect((await ledger.listTransactions(imported))[0]?.budgetMonths).toBe(5);
    for (const amount of [1, 1, 1]) {
      const result = await ledger.refundTransaction(fx, purchase.id, { amount });
      expect(typeof result).toBe("object");
    }
    const rows = await ledger.listTransactions(fx);
    const credits = rows.filter((row) => row.type === "income");
    expect(credits.reduce((sum, item) => sum + Math.round(item.amount * 100), 0)).toEqual(Math.round(purchase.amount * 100));
    expect(await ledger.refundTransaction(fx, purchase.id)).toBe("exceeds_original");
  });

  test("large backup round trip including journal", async () => {
    await ledger.createTransaction(large, entry);
    for (let batch = 0; batch < 15; batch++) {
      await db.insert(transactions).values(Array.from({ length: 200 }, () => ({
        id: crypto.randomUUID(), userId: large, externalId: crypto.randomUUID(), categoryName: entry.category,
        account: entry.account, amount: 5, date: entry.date, currency: "EUR", merchant: "Store", type: "expense", source: "manual", note: "x".repeat(400),
      })));
    }
    const backup = await exportBackup(large);
    expect(JSON.stringify(backup).length).toBeGreaterThan(4_000_000);
    await restoreBackup(largeTarget, backup);
    const restored = await exportBackup(largeTarget);
    expect(restored.data.transactions).toHaveLength(3001);
    expect(restored.data.journalPostings).toHaveLength(6002);
  }, 60_000);
}
