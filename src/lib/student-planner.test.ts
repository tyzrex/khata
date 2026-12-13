import assert from "node:assert/strict";
import test from "node:test";
import {
  computeJobSummary,
  computeSafeToSpend,
  computeSinkingFundPace,
  computeSperrkontoRunway,
  nextPayoutDateFrom,
  suggestWorkDayType,
} from "./student-planner";

test("sperrkonto runway and safe-to-spend compute payout countdown and reserves", () => {
  assert.equal(nextPayoutDateFrom("2026-12-13", 1), "2027-01-01");
  assert.equal(nextPayoutDateFrom("2026-12-01", 1), "2026-12-01");
  assert.equal(nextPayoutDateFrom("2026-02-20", 31), "2026-02-28");

  const runway = computeSperrkontoRunway({
    balance: 5952,
    monthlyPayout: 992,
    payoutDay: 1,
    today: "2026-12-13",
  });
  assert.equal(runway.fullMonths, 6);
  assert.equal(runway.nextPayoutDate, "2027-01-01");
  assert.equal(runway.daysUntilNextPayout, 19);
  assert.equal(runway.exhaustionMonth, "2027-06");

  const safe = computeSafeToSpend({
    liquidBalance: 1200,
    billsDueBeforePayout: 450,
    monthlySinkingReserve: 95,
    openDebtsYouOwe: 35,
  });
  assert.equal(safe.reserved, 580);
  assert.equal(safe.safeToSpend, 620);
});

test("sinking fund pace divides remaining goal across months until due date", () => {
  const pace = computeSinkingFundPace(
    { targetAmount: 165, savedAmount: 45, dueDate: "2027-04-01" },
    "2026-12-13",
  );
  assert.equal(pace.remaining, 120);
  assert.equal(pace.monthsUntilDue, 4);
  assert.equal(pace.monthlySetAside, 30);
  assert.equal(pace.funded, false);
});

test("student job summary tracks 140-day visa rule, HiWi exemptions, and Minijob cap", () => {
  assert.equal(suggestWorkDayType(4), "half");
  assert.equal(suggestWorkDayType(4.5), "full");

  const summary = computeJobSummary({
    shifts: [
      { date: "2026-11-10", hours: 6, grossAmount: 84, dayType: "full", loggedTransactionId: "tx1" },
      { date: "2026-12-03", hours: 4, grossAmount: 56, dayType: "half", loggedTransactionId: null },
      { date: "2026-12-08", hours: 8, grossAmount: 112, dayType: "exempt", loggedTransactionId: null },
      { date: "2026-12-11", hours: 8, grossAmount: 400, dayType: "full", loggedTransactionId: "tx2" },
    ],
    year: "2026",
    monthKey: "2026-12",
    monthlyCap: 556,
    annualDayLimit: 140,
  });

  assert.equal(summary.fullDaysUsed, 2.5);
  assert.equal(summary.halfDaysUsed, 5);
  assert.equal(summary.remainingFullDays, 137.5);
  assert.equal(summary.exemptShiftCount, 1);
  assert.equal(summary.exemptHours, 8);
  assert.equal(summary.monthGross, 568);
  assert.equal(summary.monthUnloggedGross, 168);
  assert.equal(summary.overMonthlyCap, true);
});
