import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";

/**
 * Clear a user's activity (transactions, splits, settlements, budgets, recurring bills,
 * pantry, shopping basket, product aliases, and notifications) while keeping their login,
 * AI keys, accounts, categories, friends, and groups intact.
 *
 * Deletion order respects `ON DELETE RESTRICT` on `settlements` and `shared_expenses`,
 * and lets the database journal triggers append balanced reversals automatically.
 */
export async function resetUserBook(userId: string, db = getDb()) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`DELETE FROM "quick_splits" WHERE "user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "settlements" WHERE "user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "shared_expenses" WHERE "user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "shared_expense_revisions" WHERE "owner_user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "transactions" WHERE "user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "budgets" WHERE "user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "recurring_bills" WHERE "user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "sinking_funds" WHERE "user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "work_shifts" WHERE "user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "pantry_items" WHERE "user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "shopping_basket_items" WHERE "user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "grocery_product_aliases" WHERE "user_id" = ${userId}`);
    await tx.execute(sql`DELETE FROM "notifications" WHERE "user_id" = ${userId}`);
  });
}
