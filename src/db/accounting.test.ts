import { drizzle } from "drizzle-orm/pglite";
import { exportBackup, restoreBackup, validateBackup } from "@/db/backup";
import { writeFinance } from "@/db/finance";
import { createQuickSplit, listQuickSplits } from "@/db/quick-splits";
import { deleteTransaction, refundTransaction } from "@/db/ledger";
import type { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

// A real embedded PostgreSQL engine exercises triggers, deferred constraints and
// migrations without touching the developer's database.
test("accounting migration, shared obligations, reversals and tenant boundaries", { timeout: 30_000 }, async () => {
  const db = new PGlite();
  const file = (name: string) => readFileSync(path.join(process.cwd(), "drizzle", name), "utf8");
  const migrations = JSON.parse(file("meta/_journal.json")) as { entries: { tag: string }[] };
  try {
    const splitAt = migrations.entries.findIndex((entry) => entry.tag === "0016_cute_quicksilver");
    for (const migration of migrations.entries.slice(0, splitAt)) await db.exec(file(`${migration.tag}.sql`));
    await db.exec(`INSERT INTO "user" (id,name,email,email_verified,created_at,updated_at) VALUES
      ('ledger-test','Tester','ledger-test@example.com',true,now(),now()), ('other-test','Other','other-test@example.com',true,now(),now());
      INSERT INTO transactions (id,user_id,external_id,date,type,amount,category_name,merchant,account)
        VALUES ('legacy','ledger-test','legacy','2026-10-23','transfer',200,'Transfer','Old bank credit','Bank');`);
    for (const migration of migrations.entries.slice(splitAt)) await db.exec(file(`${migration.tag}.sql`));
    const legacy = (
      await db.query<{ account_id: string; destination_account: string | null }>("SELECT account_id,destination_account FROM transactions WHERE id='legacy'")
    ).rows[0]!;
    assert.ok(legacy.account_id);
    assert.equal(legacy.destination_account, null);
    const balance = async (key: string) =>
      Number(
        (
          await db.query<{ amount: string }>(
            "SELECT COALESCE(sum(amount),0)::text AS amount FROM journal_postings p JOIN journal_transactions h ON h.id=p.journal_id WHERE h.user_id='ledger-test' AND p.account_key=$1",
            [key],
          )
        ).rows[0]!.amount,
      );
    assert.equal(await balance("unclassified-transfer"), -200);
    await db.exec(`UPDATE accounts SET opening_balance=10000 WHERE user_id='ledger-test' AND name='Bank';
      INSERT INTO accounts (id,user_id,name) VALUES ('cash','ledger-test','Cash'),('foreign','other-test','OtherBank');
      INSERT INTO transactions (id,user_id,external_id,date,type,amount,category_name,merchant,account)
        VALUES ('dinner','ledger-test','dinner','2026-10-24','expense',3000,'Food','Dinner','Bank');
      INSERT INTO people (id,user_id,name,is_self) VALUES ('me','ledger-test','Me',true),('friend','ledger-test','Friend',false);
      BEGIN;
      INSERT INTO shared_expenses (id,user_id,description,date,amount,paid_by_id,split_mode,category)
        VALUES ('meal','ledger-test','Dinner','2026-10-24',3000,'me','exact','Food');
      INSERT INTO shared_splits (expense_id,person_id,amount) VALUES ('meal','me',1000),('meal','friend',2000);
      INSERT INTO expense_transactions (expense_id,transaction_id) VALUES ('meal','dinner');
      COMMIT;`);
    assert.equal(await balance(`asset:${legacy.account_id}`), 7200);
    assert.equal(await balance("expense:Food"), 1000);
    assert.equal(await balance("receivable:friend"), 2000);
    await db.exec(`INSERT INTO transactions (id,user_id,external_id,date,type,amount,category_name,merchant,account)
      VALUES ('payment','ledger-test','payment','2026-10-24','income',2000,'Income','Friend paid','Bank');
      INSERT INTO settlements (id,user_id,from_person_id,to_person_id,amount,date,transaction_id)
        VALUES ('settled','ledger-test','friend','me',2000,'2026-10-24','payment');`);
    assert.equal(await balance("receivable:friend"), 0);
    assert.equal(await balance("income:Income"), 0, "repayments must not count as income");
    assert.equal(await balance(`asset:${legacy.account_id}`), 9200);
    await db.exec(`INSERT INTO transactions (id,user_id,external_id,date,type,amount,category_name,merchant,account,destination_account)
      VALUES ('atm','ledger-test','atm','2026-10-24','transfer',500,'Transfer','ATM','Bank','Cash');`);
    assert.equal(await balance("asset:cash"), 500);
    assert.equal(await balance(`asset:${legacy.account_id}`), 8700);
    await db.exec("UPDATE transactions SET amount=600, reconciled_at=now() WHERE id='atm'");
    assert.equal(await balance("asset:cash"), 600);
    assert.equal((await db.query<{ reconciled_at: string | null }>("SELECT reconciled_at FROM transactions WHERE id='atm'")).rows[0]!.reconciled_at, null);
    await db.exec("DELETE FROM transactions WHERE id='atm'");
    assert.equal(await balance("asset:cash"), 0);
    assert.equal(await balance(`asset:${legacy.account_id}`), 9200);
    await assert.rejects(db.exec("UPDATE transactions SET destination_account='OtherBank' WHERE id='legacy'"), /two different accounts/);
    await assert.rejects(db.exec("UPDATE transactions SET destination_account='Bank' WHERE id='legacy'"), /two different accounts/);
    await assert.rejects(db.exec("UPDATE journal_postings SET amount=1 WHERE account_key='asset:cash'"), /immutable/);
    const header = (await db.query<{ id: string }>("SELECT id FROM journal_transactions LIMIT 1")).rows[0]!.id;
    await assert.rejects(db.query("INSERT INTO journal_postings (id,journal_id,account_key,amount) VALUES ('tamper',$1,'tamper',0)", [header]), /immutable/);
    await assert.rejects(
      db.exec(`INSERT INTO journal_transactions (id,user_id,source_id,action,date,description)
      VALUES ('empty','ledger-test','bad','posted','2026-10-24','Bad journal')`),
      /balanced postings/,
    );
    await assert.rejects(
      db.exec(`BEGIN;
      INSERT INTO journal_transactions (id,user_id,source_id,action,date,description) VALUES ('bad','ledger-test','bad','posted','2026-10-24','Bad journal');
      INSERT INTO journal_postings (id,journal_id,account_key,amount) VALUES ('bad1','bad','x',1),('bad2','bad','y',2);
      COMMIT;`),
      /balanced postings/,
    );
    await db.exec("ROLLBACK");
    const repository = drizzle(db, { schema }) as unknown as ReturnType<typeof getDb>;
    await writeFinance("ledger-test", { action: "budget", category: "Food", month: "2026-10-01", amount: 5000 }, repository);
    await writeFinance(
      "ledger-test",
      { action: "bill", description: "Rent", account: "Bank", category: "Bills", amount: 100, direction: "expense", cadence: "monthly", nextDate: "2026-01-31" },
      repository,
    );
    const bill = (await db.query<{ id: string }>("SELECT id FROM recurring_bills LIMIT 1")).rows[0]!;
    await writeFinance("ledger-test", { action: "payBill", id: bill.id, version: 1 }, repository);
    await writeFinance("ledger-test", { action: "payBill", id: bill.id, version: 1 }, repository);
    assert.equal((await db.query("SELECT id FROM transactions WHERE source='recurring'")).rows.length, 1, "bill retries record one expense");
    assert.equal((await db.query<{ next_date: string }>("SELECT next_date::text FROM recurring_bills LIMIT 1")).rows[0]!.next_date, "2026-02-28");
    await writeFinance("ledger-test", { action: "payBill", id: bill.id, version: 2 }, repository);
    assert.equal((await db.query<{ next_date: string }>("SELECT next_date::text FROM recurring_bills LIMIT 1")).rows[0]!.next_date, "2026-03-31");

    await writeFinance(
      "ledger-test",
      { action: "bill", description: "Sperrkonto payout", account: "Bank", category: "Income", amount: 934, direction: "income", cadence: "monthly", nextDate: "2026-11-30" },
      repository,
    );
    const incomeBill = (
      await db.query<{ id: string }>("SELECT id FROM recurring_bills WHERE description = 'Sperrkonto payout'")
    ).rows[0]!;
    await writeFinance("ledger-test", { action: "payBill", id: incomeBill.id, version: 1 }, repository);
    await writeFinance("ledger-test", { action: "payBill", id: incomeBill.id, version: 1 }, repository);
    const incomeRows = await db.query<{ type: string; amount: string; next_date: string }>(
      `SELECT t.type, t.amount::text, b.next_date::text
         FROM transactions t JOIN recurring_bills b ON b.id = $1
        WHERE t.external_id = $2`,
      [incomeBill.id, `bill-${incomeBill.id}-1`],
    );
    assert.equal(incomeRows.rows.length, 1, "income retries record one entry");
    assert.equal(incomeRows.rows[0]!.type, "income");
    assert.equal(incomeRows.rows[0]!.amount, "934.00");
    assert.equal(incomeRows.rows[0]!.next_date, "2026-12-30");
    await createQuickSplit("ledger-test", { title: "Lunch", currency: "EUR", people: ["A", "B"], paidBy: "A", items: [{ description: "Meal", amount: 5, people: ["A", "B"] }] }, repository);
    const portable = await exportBackup("ledger-test", repository, []);
    assert.ok(validateBackup(portable));
    const broken = structuredClone(portable);
    broken.data.journalPostings[0]!.amount = 12345;
    assert.throws(() => validateBackup(broken), /not balanced/);
    await assert.rejects(restoreBackup("other-test", portable, repository), /customized accounts/);
    await db.exec("DELETE FROM accounts WHERE id='foreign'");
    await restoreBackup("other-test", portable, repository);
    await assert.rejects(restoreBackup("other-test", portable, repository), /empty book/);
    const restored = await exportBackup("other-test", repository, []);
    assert.equal(restored.data.transactions.length, portable.data.transactions.length);
    assert.equal(restored.data.journalTransactions.length, portable.data.journalTransactions.length);
    assert.equal(restored.data.journalPostings.length, portable.data.journalPostings.length);
    assert.equal(restored.data.sharedSplits.length, portable.data.sharedSplits.length);
    assert.equal(restored.data.sharedExpenses.length, portable.data.sharedExpenses.length);
    assert.equal(restored.data.quickSplits.length, 1);
    assert.notEqual(restored.data.quickSplits[0]!.tokenHash, portable.data.quickSplits[0]!.tokenHash);
    assert.equal((await listQuickSplits("other-test", repository))[0]!.bill.total, 5);
    assert.equal(restored.data.budgets.length, 1);
    assert.equal(restored.data.recurringBills.length, 2);
    assert.equal(
      restored.data.accounts.some((r) => portable.data.accounts.some((old) => r.id === old.id)),
      false,
    );
    assert.equal(
      restored.data.people.some((p) => p.linkedUserId !== null),
      false,
    );
    const restoredDinner = restored.data.transactions.find((t) => t.externalId === "dinner")!;
    await db.query("UPDATE transactions SET amount=3018 WHERE id=$1", [restoredDinner.id]);
    const restoredFood = await db.query<{ amount: string }>(
      "SELECT sum(p.amount)::text AS amount FROM journal_postings p JOIN journal_transactions h ON h.id=p.journal_id WHERE h.user_id='other-test' AND p.account_key='expense:Food'",
    );
    assert.equal(Number(restoredFood.rows[0]!.amount), 1000, "restored shared links retain correct journal history");

    // A bank edit must update the shared reclassification at the same commit.
    await db.exec("UPDATE transactions SET amount=3018 WHERE id='dinner'");
    assert.equal(await balance("expense:Food"), 1000);
    assert.equal(await balance("clearing:unmatched-shared"), 18);
    await db.exec("DELETE FROM shared_expenses WHERE id='meal'");
    assert.equal(await balance("expense:Food"), 3018);
    assert.equal(await balance("clearing:unmatched-shared"), 0);
    const beforeReceivable = await balance("receivable:friend");
    await db.exec(`BEGIN;
      INSERT INTO shared_expenses (id,user_id,description,date,amount,paid_by_id,payers,split_mode,category)
        VALUES ('multi','ledger-test','Split cab','2026-10-25',600,'me','[{"personId":"me","amount":400},{"personId":"friend","amount":200}]'::jsonb,'equal','Transport');
      INSERT INTO shared_splits (expense_id,person_id,amount) VALUES ('multi','me',300),('multi','friend',300);
      COMMIT;`);
    assert.equal(await balance("expense:Transport"), 300);
    assert.equal(await balance("receivable:friend"), beforeReceivable + 100);
    await db.exec("DELETE FROM shared_expenses WHERE id='multi'");

    // Deleting the latest recurring bill payment appends a journal reversal AND rolls the bill back one cycle.
    const latestBillTx = (
      await db.query<{ id: string }>("SELECT id FROM transactions WHERE external_id = $1", [`bill-${bill.id}-2`])
    ).rows[0]!;
    const balanceBeforeBillDelete = await balance(`asset:${legacy.account_id}`);
    assert.equal(await deleteTransaction("ledger-test", latestBillTx.id, repository), true);
    assert.equal(await balance(`asset:${legacy.account_id}`), balanceBeforeBillDelete + 100, "deleting a payment returns the account balance");
    const rolledBill = (
      await db.query<{ next_date: string; version: number }>("SELECT next_date::text, version FROM recurring_bills WHERE id = $1", [bill.id])
    ).rows[0]!;
    assert.equal(rolledBill.next_date, "2026-02-28");
    assert.equal(rolledBill.version, 2);

    // Fintech partial refund keeps the original expense, posts a balanced refund credit, and returns funds to the account.
    const balanceBeforeRefund = await balance(`asset:${legacy.account_id}`);
    const refund = await refundTransaction("ledger-test", "dinner", { amount: 500, date: "2026-10-26", note: "Partial refund" }, repository);
    assert.notEqual(refund, "not_found");
    assert.notEqual(refund, "not_expense");
    assert.notEqual(refund, "exceeds_original");
    if (typeof refund !== "string") {
      assert.equal(refund.type, "income");
      assert.equal(refund.source, "refund");
      assert.equal(refund.amount, 500);
    }
    assert.equal(await balance(`asset:${legacy.account_id}`), balanceBeforeRefund + 500, "partial refund credits back the account");

    const unbalanced = await db.query("SELECT journal_id FROM journal_postings GROUP BY journal_id HAVING sum(amount)<>0");
    assert.equal(unbalanced.rows.length, 0);
    await db.exec(
      `DELETE FROM settlements WHERE user_id='ledger-test'; DELETE FROM transactions WHERE user_id='ledger-test'; DELETE FROM "user" WHERE id='ledger-test';`,
    );
    assert.equal((await db.query("SELECT id FROM journal_transactions WHERE user_id='ledger-test'")).rows.length, 0);
    assert.equal((await db.query("SELECT id FROM accounts WHERE user_id='other-test'")).rows.length, portable.data.accounts.length);
  } finally {
    await db.close();
  }
});
