import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import type { getDb } from "@/db/client";
import {
  addBasketItems,
  clearCheckedBasketItems,
  getGroceryWorkspace,
  updateBasketItem,
  updatePantryItem,
  upsertGroceryAliases,
  upsertPantryItems,
} from "@/db/groceries";
import * as schema from "@/db/schema";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

test(
  "pantry, shopping basket, and product aliases persist per user cleanly",
  { timeout: 30_000 },
  async () => {
    const pglite = new PGlite();
    await pglite.exec(`
      CREATE TABLE "user" ("id" text PRIMARY KEY);
      INSERT INTO "user" ("id") VALUES ('user-a'), ('user-b');
    `);
    await pglite.exec(readFileSync(path.join(process.cwd(), "drizzle", "0024_right_emma_frost.sql"), "utf8"));
    const db = drizzle(pglite, { schema }) as unknown as ReturnType<typeof getDb>;

    await upsertPantryItems(
      "user-a",
      [
        { name: "Oat milk", quantity: 1, unit: "l", status: "low", category: "dairy", source: "ai" },
        { name: "Eggs", quantity: 6, unit: "pcs", status: "stocked", category: "dairy", source: "manual" },
      ],
      db,
    );
    await upsertPantryItems("user-a", [{ name: "Oat   milk", quantity: 0, status: "out" }], db);

    const workspaceA = await getGroceryWorkspace("user-a", db);
    assert.equal(workspaceA.pantry.length, 2);
    const oat = workspaceA.pantry.find((item) => item.normalizedName === "oat milk")!;
    assert.equal(oat.status, "out");
    await updatePantryItem("user-a", oat.id, { status: "stocked", quantity: 2 }, db);

    const basket = await addBasketItems(
      "user-a",
      [
        { name: "Oat milk", quantity: 2, unit: "l", estimatedPrice: 1.19, preferredStore: "Lidl", source: "pantry" },
        { name: "Bananas", quantity: 1, unit: "kg", estimatedPrice: 1.49, preferredStore: "Lidl", source: "manual" },
      ],
      db,
    );
    assert.equal(basket.length, 2);
    await updateBasketItem("user-a", basket[0]!.id, { checked: true }, db);
    const cleared = await clearCheckedBasketItems("user-a", db);
    assert.equal(cleared, 1);

    await upsertGroceryAliases(
      "user-a",
      [{ sourceKey: "ja haferdrink", canonicalName: "Oat milk", category: "dairy" }],
      db,
    );

    const finalA = await getGroceryWorkspace("user-a", db);
    assert.equal(finalA.basket.length, 1);
    assert.equal(finalA.basket[0]!.name, "Bananas");
    assert.equal(finalA.aliases.length, 1);

    const finalB = await getGroceryWorkspace("user-b", db);
    assert.equal(finalB.pantry.length, 0);
    assert.equal(finalB.basket.length, 0);
    assert.equal(finalB.aliases.length, 0);
  },
);
