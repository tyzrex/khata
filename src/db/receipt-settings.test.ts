import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import type { getDb } from "@/db/client";
import {
  deleteReceiptReaderConfig,
  getReceiptReaderConfig,
  loadReceiptReaderSecret,
  saveReceiptReaderConfig,
} from "@/db/receipt-settings";
import * as schema from "@/db/schema";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

test(
  "receipt reader config keeps the saved key for model-only updates",
  { timeout: 30_000 },
  async () => {
    const pglite = new PGlite();
    const originalSecret = process.env.BETTER_AUTH_SECRET;
    process.env.BETTER_AUTH_SECRET = "receipt-reader-test-secret-that-is-long-enough";
    try {
      await pglite.exec(`
        CREATE TABLE "user" ("id" text PRIMARY KEY);
        INSERT INTO "user" ("id") VALUES ('reader-user'), ('other-user');
      `);
      await pglite.exec(readFileSync(path.join(process.cwd(), "drizzle", "0020_early_micromacro.sql"), "utf8"));
      await pglite.exec(readFileSync(path.join(process.cwd(), "drizzle", "0023_cute_mojo.sql"), "utf8"));
      const db = drizzle(pglite, { schema }) as unknown as ReturnType<typeof getDb>;

      assert.deepEqual(await getReceiptReaderConfig("reader-user", db), {
        configured: false,
        provider: null,
        model: null,
        keyHint: null,
      });

      const saved = await saveReceiptReaderConfig(
        "reader-user",
        { provider: "openai", apiKey: "sk-test-1234567890", model: "gpt-4.1-mini" },
        db,
      );
      assert.deepEqual(saved, {
        configured: true,
        provider: "openai",
        model: "gpt-4.1-mini",
        keyHint: "sk-t…7890",
      });
      assert.deepEqual(await loadReceiptReaderSecret("reader-user", db), {
        provider: "openai",
        model: "gpt-4.1-mini",
        apiKey: "sk-test-1234567890",
      });

      const modelOnly = await saveReceiptReaderConfig("reader-user", { provider: "openai", model: "gpt-4.1" }, db);
      assert.equal(modelOnly.model, "gpt-4.1");
      assert.equal(modelOnly.keyHint, "sk-t…7890");
      assert.equal((await loadReceiptReaderSecret("reader-user", db))?.apiKey, "sk-test-1234567890");

      await assert.rejects(
        () => saveReceiptReaderConfig("reader-user", { provider: "anthropic", model: "claude-haiku-4-5" }, db),
        /new API key/,
      );

      const switched = await saveReceiptReaderConfig(
        "reader-user",
        { provider: "anthropic", apiKey: "sk-ant-9876543210", model: null },
        db,
      );
      assert.equal(switched.provider, "anthropic");
      assert.equal(switched.model, null);
      assert.equal((await loadReceiptReaderSecret("reader-user", db))?.apiKey, "sk-ant-9876543210");

      await saveReceiptReaderConfig("other-user", { provider: "gemini", apiKey: "fake-gemini-key" }, db);
      assert.equal((await getReceiptReaderConfig("other-user", db)).provider, "gemini");
      assert.equal((await getReceiptReaderConfig("reader-user", db)).provider, "anthropic");

      await deleteReceiptReaderConfig("reader-user", db);
      assert.equal((await getReceiptReaderConfig("reader-user", db)).configured, false);
      assert.equal(await loadReceiptReaderSecret("reader-user", db), null);
    } finally {
      if (originalSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
      else process.env.BETTER_AUTH_SECRET = originalSecret;
      await pglite.close();
    }
  },
);
