import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { createQuickSplit, listQuickSplits, readQuickSplit, renewQuickSplit, revokeQuickSplit } from "@/db/quick-splits";

test("quick split links are private capabilities, owner-managed, replaceable and revocable", async () => {
  const pg = new PGlite();
  try {
    await pg.exec('CREATE TABLE "user" ("id" text PRIMARY KEY); INSERT INTO "user" VALUES (\'owner\'), (\'other\');');
    await pg.exec(readFileSync("drizzle/0031_damp_franklin_richards.sql", "utf8"));
    const db = drizzle(pg, { schema }) as unknown as ReturnType<typeof getDb>;
    const created = await createQuickSplit("owner", { title: "Lunch", currency: "EUR", people: ["A", "B"], paidBy: "A", items: [{ description: "Meal", amount: 5, people: ["A", "B"] }] }, db);
    const token = created.path.split("/").at(-1)!;
    expect((await readQuickSplit(token, db))?.total).toBe(5);
    expect(await listQuickSplits("other", db)).toEqual([]);
    await expect(revokeQuickSplit("other", created.id, db)).rejects.toThrow();
    const replacement = await renewQuickSplit("owner", created.id, db);
    const next = replacement.path.split("/").at(-1)!;
    expect(await readQuickSplit(token, db)).toBeNull();
    expect((await readQuickSplit(next, db))?.title).toBe("Lunch");
    await revokeQuickSplit("owner", created.id, db);
    expect(await readQuickSplit(next, db)).toBeNull();
  } finally { await pg.close(); }
});
