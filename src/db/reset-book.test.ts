import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import type { getDb } from "@/db/client";
import { resetUserBook } from "@/db/reset-book";
import * as schema from "@/db/schema";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

test("resetUserBook clears entries, splits, budgets, and grocery state while keeping accounts and other users intact", { timeout: 30_000 }, async () => {
  const pglite = new PGlite();
  await pglite.exec(`
    CREATE TABLE "user" ("id" text PRIMARY KEY, "name" text NOT NULL DEFAULT 'User');
    CREATE TABLE "accounts" ("id" text PRIMARY KEY, "user_id" text NOT NULL, "name" text NOT NULL, "opening_balance" numeric(14,2) NOT NULL DEFAULT 0);
    CREATE TABLE "categories" ("id" text PRIMARY KEY, "user_id" text NOT NULL, "name" text NOT NULL, "kind" text NOT NULL);
    CREATE TABLE "people" ("id" text PRIMARY KEY, "user_id" text NOT NULL, "name" text NOT NULL, "is_self" boolean NOT NULL DEFAULT false, "linked_user_id" text);
    CREATE TABLE "groups" ("id" text PRIMARY KEY, "user_id" text NOT NULL, "name" text NOT NULL);
    CREATE TABLE "transactions" (
      "id" text PRIMARY KEY, "user_id" text NOT NULL, "external_id" text, "date" date NOT NULL, "type" text NOT NULL,
      "amount" numeric(14,2) NOT NULL, "currency" text NOT NULL DEFAULT 'EUR', "foreign_amount" numeric(14,2), "fx_rate" numeric(18,6),
      "category_name" text NOT NULL, "merchant" text NOT NULL, "account" text NOT NULL, "account_id" text,
      "destination_account" text, "destination_account_id" text, "transfer_direction" text NOT NULL DEFAULT 'in',
      "note" text NOT NULL DEFAULT '', "receipt_data" jsonb, "source" text NOT NULL DEFAULT 'manual',
      "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE "shared_expenses" (
      "id" text PRIMARY KEY, "user_id" text NOT NULL, "group_id" text, "description" text NOT NULL,
      "date" date NOT NULL, "amount" numeric(14,2) NOT NULL, "paid_by_id" text NOT NULL, "payers" jsonb,
      "split_mode" text NOT NULL, "items" jsonb, "note" text NOT NULL DEFAULT '',
      "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE "shared_splits" ("expense_id" text NOT NULL REFERENCES "shared_expenses"("id") ON DELETE CASCADE, "person_id" text NOT NULL, "amount" numeric(14,2) NOT NULL, "weight" numeric(14,4));
    CREATE TABLE "expense_transactions" ("expense_id" text NOT NULL REFERENCES "shared_expenses"("id") ON DELETE CASCADE, "transaction_id" text NOT NULL);
    CREATE TABLE "shared_expense_revisions" ("id" text PRIMARY KEY, "expense_id" text NOT NULL, "owner_user_id" text NOT NULL);
    CREATE TABLE "settlements" (
      "id" text PRIMARY KEY, "user_id" text NOT NULL, "group_id" text, "from_person_id" text NOT NULL,
      "to_person_id" text NOT NULL, "amount" numeric(14,2) NOT NULL, "date" date NOT NULL, "transaction_id" text, "note" text NOT NULL DEFAULT '',
      "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE "budgets" ("id" text PRIMARY KEY, "user_id" text NOT NULL, "category" text NOT NULL, "month" date NOT NULL, "amount" numeric(14,2) NOT NULL);
    CREATE TABLE "recurring_bills" ("id" text PRIMARY KEY, "user_id" text NOT NULL, "description" text NOT NULL);
    CREATE TABLE "notifications" ("id" text PRIMARY KEY, "user_id" text NOT NULL, "title" text NOT NULL);
  `);
  await pglite.exec(readFileSync(path.join(process.cwd(), "drizzle", "0024_right_emma_frost.sql"), "utf8"));
  await pglite.exec(readFileSync(path.join(process.cwd(), "drizzle", "0027_dark_xorn.sql"), "utf8"));
  await pglite.exec(readFileSync(path.join(process.cwd(), "drizzle", "0031_damp_franklin_richards.sql"), "utf8"));

  await pglite.exec(`
    INSERT INTO "user" ("id", "name") VALUES ('u1', 'Sulav'), ('u2', 'Other');
    INSERT INTO "quick_splits" ("id", "user_id", "token_hash", "bill") VALUES ('q1', 'u1', 'hash1', '{}'), ('q2', 'u2', 'hash2', '{}');
    INSERT INTO "accounts" ("id", "user_id", "name") VALUES ('a1', 'u1', 'Girokonto'), ('a2', 'u2', 'Cash');
    INSERT INTO "categories" ("id", "user_id", "name", "kind") VALUES ('c1', 'u1', 'Groceries', 'expense');
    INSERT INTO "people" ("id", "user_id", "name", "is_self") VALUES ('p1', 'u1', 'Sulav', true), ('p2', 'u1', 'Alex', false);
    INSERT INTO "transactions" ("id", "user_id", "date", "type", "amount", "category_name", "merchant", "account") VALUES
      ('t1', 'u1', '2026-12-10', 'expense', 25.00, 'Groceries', 'REWE', 'Girokonto'),
      ('t2', 'u2', '2026-12-10', 'expense', 12.00, 'Food', 'Cafe', 'Cash');
    INSERT INTO "shared_expenses" ("id", "user_id", "description", "date", "amount", "paid_by_id", "split_mode") VALUES
      ('e1', 'u1', 'REWE', '2026-12-10', 25.00, 'p1', 'equal');
    INSERT INTO "shared_splits" ("expense_id", "person_id", "amount") VALUES ('e1', 'p1', 12.50), ('e1', 'p2', 12.50);
    INSERT INTO "settlements" ("id", "user_id", "from_person_id", "to_person_id", "amount", "date") VALUES ('s1', 'u1', 'p2', 'p1', 12.50, '2026-12-11');
    INSERT INTO "budgets" ("id", "user_id", "category", "month", "amount") VALUES ('b1', 'u1', 'Groceries', '2026-12-01', 300.00);
    INSERT INTO "pantry_items" ("id", "user_id", "name", "normalized_name") VALUES ('pi1', 'u1', 'Butter', 'butter');
    INSERT INTO "shopping_basket_items" ("id", "user_id", "name", "normalized_name") VALUES ('sb1', 'u1', 'Fish', 'fish');
    INSERT INTO "grocery_product_aliases" ("id", "user_id", "source_key", "canonical_name") VALUES ('ga1', 'u1', 'markenbutter', 'Butter');
    INSERT INTO "sinking_funds" ("id", "user_id", "name", "target_amount", "due_date") VALUES ('sf1', 'u1', 'Semesterbeitrag', 165.00, '2027-04-01');
    INSERT INTO "work_shifts" ("id", "user_id", "date", "employer", "hours", "hourly_rate", "gross_amount") VALUES ('ws1', 'u1', '2026-12-10', 'TU Ilmenau', 4, 13.90, 55.60);
  `);

  const db = drizzle(pglite, { schema }) as unknown as ReturnType<typeof getDb>;
  await resetUserBook("u1", db);

  const count = async (table: string, uid: string) => {
    const res = await pglite.query<{ c: string }>(`SELECT count(*)::text AS c FROM "${table}" WHERE "user_id" = $1`, [uid]);
    return Number(res.rows[0]!.c);
  };

  assert.equal(await count("transactions", "u1"), 0);
  assert.equal(await count("quick_splits", "u1"), 0);
  assert.equal(await count("quick_splits", "u2"), 1);
  assert.equal(await count("shared_expenses", "u1"), 0);
  assert.equal(await count("settlements", "u1"), 0);
  assert.equal(await count("budgets", "u1"), 0);
  assert.equal(await count("pantry_items", "u1"), 0);
  assert.equal(await count("shopping_basket_items", "u1"), 0);
  assert.equal(await count("grocery_product_aliases", "u1"), 0);
  assert.equal(await count("sinking_funds", "u1"), 0);
  assert.equal(await count("work_shifts", "u1"), 0);
  assert.equal(await count("accounts", "u1"), 1);
  assert.equal(await count("categories", "u1"), 1);
  assert.equal(await count("people", "u1"), 2);
  assert.equal(await count("transactions", "u2"), 1);
});
