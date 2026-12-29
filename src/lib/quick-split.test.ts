import { expect, test } from "bun:test";
import { quickSplitInput, calculateQuickSplit } from "@/lib/quick-split";

const input = { title: "Dinner", currency: "eur", people: ["Alex", "Sam", "Priya"], paidBy: "Alex", items: [
  { description: "Pizza", amount: 10, people: ["Alex", "Sam", "Priya"] },
  { description: "Drink", amount: 2.5, people: ["Sam"] },
] };

test("quick split allocates each item to selected people and reconciles cents", () => {
  const bill = calculateQuickSplit(quickSplitInput.parse(input));
  expect(bill.currency).toBe("EUR");
  expect(bill.total).toBe(12.5);
  expect(bill.shares).toEqual([{ name: "Alex", amount: 3.34 }, { name: "Sam", amount: 5.83 }, { name: "Priya", amount: 3.33 }]);
});
test("quick split rejects ambiguous names, unknown participants, and fractional cents", () => {
  expect(quickSplitInput.safeParse({ ...input, people: ["Alex", "alex"] }).success).toBe(false);
  expect(quickSplitInput.safeParse({ ...input, items: [{ description: "Food", amount: 1, people: ["Other"] }] }).success).toBe(false);
  expect(quickSplitInput.safeParse({ ...input, items: [{ description: "Food", amount: 1.001, people: ["Alex"] }] }).success).toBe(false);
});
