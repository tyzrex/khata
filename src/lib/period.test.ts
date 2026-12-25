import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { monthBounds, summarize, weekBounds } from "./period";

test("the week of 7 Oct 2026 runs Monday to Sunday", () => {
  assert.deepEqual(weekBounds("2026-10-07"), { start: "2026-10-05", end: "2026-10-11" });
  assert.deepEqual(monthBounds("2026-10-07"), { start: "2026-10-01", end: "2026-10-31" });
});

test("sample week spends 127.30 and has income 2850, excluding transfers", () => {
  const seed = JSON.parse(readFileSync(path.join(process.cwd(), "seed/week-of-2026-10-05.json"), "utf8")) as {
    transactions: { date: string; type: "expense" | "income" | "transfer"; amount: number; category: string }[];
  };
  const summary = summarize(seed.transactions, "2026-10-07");
  assert.equal(summary.week.spent, 127.3);
  assert.equal(summary.week.credits, 2850);
  assert.equal(summary.week.income, 2850);
  assert.equal(summary.week.transfers, 89.5);
  assert.equal(summary.week.net, 2722.7);
  assert.equal(summary.month.spent, 127.3);
  assert.equal(summary.month.credits, 2850);
  assert.equal(summary.week.byCategory[0]?.category, "Transport");
  assert.equal(summary.week.byCategory[0]?.amount, 58);
  assert.equal(summary.week.daily.find((day) => day.date === "2026-10-06")?.spent, 127.3);
  assert.equal(summary.week.daily.find((day) => day.date === "2026-10-05")?.spent, 0);
  assert.equal(summary.week.daily.length, 7);
});

test("refunds credit the account without inflating earned income", () => {
  const date = "2026-10-07";
  const { month } = summarize([
    { date, type: "expense", amount: 80, category: "Food" },
    { date, type: "income", amount: 20, category: "Food", source: "refund" },
    { date, type: "income", amount: 90, category: "Salary" },
  ], date);
  assert.equal(month.income, 90);
  assert.equal(month.refunds, 20);
  assert.equal(month.credits, 110);
  assert.equal(month.net, 30);
});
