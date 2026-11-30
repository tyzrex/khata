import assert from "node:assert/strict";
import test from "node:test";
import { sampleExpenses, sampleSettlements } from "./sample-book";
import { buildSplits, netsFromDebts, pairwiseDebts, primaryPayerId, simplifyNets, validateExpensePayers } from "./split";

test("equal split of NPR 100 across three people keeps the paisa", () => {
  const splits = buildSplits({
    mode: "equal",
    total: 100,
    paidById: "a",
    participants: [{ personId: "a" }, { personId: "b" }, { personId: "c" }],
  });
  assert.deepEqual(
    splits.map((split) => split.amount),
    [33.34, 33.33, 33.33],
  );
  assert.equal(
    splits.reduce((total, split) => total + split.amount, 0),
    100,
  );
});

test("a payer can cover a friend and take no share", () => {
  const splits = buildSplits({
    mode: "equal",
    total: 40,
    paidById: "me",
    participants: [{ personId: "friend" }],
  });
  assert.deepEqual(splits, [{ personId: "friend", amount: 40, weight: null }]);
  assert.deepEqual(pairwiseDebts([{ groupId: null, paidById: "me", splits }], []), [{ fromId: "friend", toId: "me", amount: 40 }]);
});

test("exact shares must add up to the total", () => {
  assert.throws(
    () =>
      buildSplits({
        mode: "exact",
        total: 100,
        paidById: "a",
        participants: [
          { personId: "a", amount: 40 },
          { personId: "b", amount: 40 },
        ],
      }),
    /add up/,
  );
});

test("the WG sample leaves you owing Lena and Jonas and owed by Mia", () => {
  const expenses = sampleExpenses.map((expense) => {
    const splits = buildSplits({
      mode: expense.splitMode,
      total: expense.amount,
      paidById: expense.paidById,
      participants: expense.participants,
    });
    return { groupId: expense.groupId, paidById: expense.paidById, splits };
  });
  const settlements = sampleSettlements.map((settlement) => ({
    groupId: settlement.groupId,
    fromPersonId: settlement.fromPersonId,
    toPersonId: settlement.toPersonId,
    amount: settlement.amount,
  }));
  const debts = pairwiseDebts(expenses, settlements);
  const youOwe = debts.filter((debt) => debt.fromId === "person-self");
  const youAreOwed = debts.filter((debt) => debt.toId === "person-self");
  assert.deepEqual(youOwe, [
    { fromId: "person-self", toId: "person-lena", amount: 21.5 },
    { fromId: "person-self", toId: "person-jonas", amount: 21 },
  ]);
  assert.deepEqual(youAreOwed, [{ fromId: "person-mia", toId: "person-self", amount: 12 }]);

  const people = ["person-self", "person-lena", "person-jonas", "person-mia"];
  const nets = netsFromDebts(people, debts);
  assert.equal(nets.find((net) => net.id === "person-self")?.amount, -30.5);
  const simplified = simplifyNets(nets);
  const youPay = simplified.filter((debt) => debt.fromId === "person-self").reduce((total, debt) => total + debt.amount, 0);
  const youReceive = simplified.filter((debt) => debt.toId === "person-self").reduce((total, debt) => total + debt.amount, 0);
  assert.equal(Math.round((youPay - youReceive) * 100), 3050);
});

test("adjust mode splits remainder equally on top of signed adjustments", () => {
  const splits = buildSplits({
    mode: "adjust",
    total: 100,
    paidById: "a",
    participants: [
      { personId: "a", weight: 10 },
      { personId: "b", weight: -5 },
      { personId: "c", weight: 0 },
    ],
  });
  // Remaining 100 - (10 - 5 + 0) = 95 -> 31.67, 31.67, 31.66 + adjustments -> 41.67, 26.67, 31.66
  assert.deepEqual(
    splits.map((split) => split.amount),
    [41.67, 26.67, 31.66],
  );
  assert.throws(
    () =>
      buildSplits({
        mode: "adjust",
        total: 50,
        paidById: "a",
        participants: [
          { personId: "a", weight: 0 },
          { personId: "b", weight: -60 },
        ],
      }),
    /negative share/,
  );
});

test("multi-payer pairwiseDebts nets each payer against their own share", () => {
  const payers = validateExpensePayers(
    [
      { personId: "a", amount: 40 },
      { personId: "b", amount: 20 },
    ],
    60,
  );
  assert.equal(primaryPayerId(payers), "a");
  const debts = pairwiseDebts(
    [
      {
        groupId: "g1",
        paidById: "a",
        payers,
        splits: [
          { personId: "a", amount: 20 },
          { personId: "b", amount: 20 },
          { personId: "c", amount: 20 },
        ],
      },
    ],
    [],
    "g1",
  );
  assert.deepEqual(debts, [{ fromId: "c", toId: "a", amount: 20 }]);
  assert.throws(
    () => validateExpensePayers([{ personId: "a", amount: 30 }], 60),
    /add up/,
  );
});
