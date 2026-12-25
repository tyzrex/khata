import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  budgets,
  recurringBills,
  transactions,
  journalTransactions,
  journalPostings,
  studentProfiles,
  sinkingFunds,
  workShifts,
} from "@/db/schema";
import { holdNamedAccount } from "@/db/accounts";
import { getBookPreferences } from "@/db/book-preferences";
import { holdNamedCategory } from "@/db/categories";
import { nextOccurrence, type BillCadence } from "@/lib/finance";
import { roundMoney } from "@/lib/money";
import { todayInTimezone } from "@/lib/period";
import { DEFAULT_STUDENT_PROFILE, type StudentProfileDto } from "@/lib/student-planner";
import { ConflictError, NotFoundError } from "@/server/errors";
import type { FinanceAction } from "@/lib/finance-schemas";

export async function readFinance(userId: string) {
  const db = getDb();
  const [budgetRows, bills, journal, profileRows, fundRows, shiftRows] = await Promise.all([
    db.select().from(budgets).where(eq(budgets.userId, userId)),
    db.select().from(recurringBills).where(eq(recurringBills.userId, userId)),
    db
      .select()
      .from(journalTransactions)
      .where(eq(journalTransactions.userId, userId))
      .orderBy(desc(journalTransactions.createdAt), desc(journalTransactions.id))
      .limit(50),
    db.select().from(studentProfiles).where(eq(studentProfiles.userId, userId)).limit(1),
    db
      .select()
      .from(sinkingFunds)
      .where(eq(sinkingFunds.userId, userId))
      .orderBy(asc(sinkingFunds.dueDate), asc(sinkingFunds.createdAt)),
    db
      .select()
      .from(workShifts)
      .where(eq(workShifts.userId, userId))
      .orderBy(desc(workShifts.date), desc(workShifts.createdAt)),
  ]);
  const postings = journal.length
    ? await db
        .select()
        .from(journalPostings)
        .where(
          inArray(
            journalPostings.journalId,
            journal.map((j) => j.id),
          ),
        )
    : [];
  const rawProfile = profileRows[0];
  const studentProfile: StudentProfileDto = rawProfile
    ? {
        sperrkontoProvider: rawProfile.sperrkontoProvider,
        sperrkontoBalance: rawProfile.sperrkontoBalance,
        sperrkontoMonthlyPayout: rawProfile.sperrkontoMonthlyPayout,
        sperrkontoPayoutDay: rawProfile.sperrkontoPayoutDay,
        visaRenewalDate: rawProfile.visaRenewalDate ?? null,
        jobEmployer: rawProfile.jobEmployer,
        jobHourlyRate: rawProfile.jobHourlyRate,
        jobMonthlyCap: rawProfile.jobMonthlyCap,
        jobAnnualDayLimit: rawProfile.jobAnnualDayLimit,
      }
    : { ...DEFAULT_STUDENT_PROFILE };
  return {
    budgets: budgetRows,
    bills,
    journal: journal.map((j) => ({ ...j, postings: postings.filter((p) => p.journalId === j.id) })),
    studentProfile,
    sinkingFunds: fundRows,
    workShifts: shiftRows,
  };
}
export type FinanceData = Awaited<ReturnType<typeof readFinance>>;

function shiftDueDateMonths(dateIso: string, months: number): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  const next = new Date(Date.UTC(y || 2026, (m || 1) - 1 + months, 1));
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(d || 1, last));
  return next.toISOString().slice(0, 10);
}

export async function writeFinance(userId: string, action: FinanceAction, db = getDb()) {
  if (action.action === "budget") {
    await db.transaction(async (tx) => {
      await holdNamedCategory(userId, action.category, "expense", tx);
      await tx
        .insert(budgets)
        .values({
          id: crypto.randomUUID(),
          userId,
          category: action.category,
          month: action.month,
          amount: action.amount,
          spanMonths: action.spanMonths ?? 1,
        })
        .onConflictDoUpdate({
          target: [budgets.userId, budgets.category, budgets.month],
          set: { amount: action.amount, spanMonths: action.spanMonths ?? 1 },
        });
    });
  } else if (action.action === "removeBudget") {
    await db.delete(budgets).where(and(eq(budgets.userId, userId), eq(budgets.id, action.id)));
  } else if (action.action === "copyBudgets") {
    await db.transaction(async (tx) => {
      const source = await tx
        .select()
        .from(budgets)
        .where(and(eq(budgets.userId, userId), eq(budgets.month, action.fromMonth)));
      const monthlyOnly = source.filter((item) => (item.spanMonths ?? 1) === 1);
      for (const item of monthlyOnly) {
        await tx
          .insert(budgets)
          .values({
            id: crypto.randomUUID(),
            userId,
            category: item.category,
            month: action.toMonth,
            amount: item.amount,
            spanMonths: 1,
          })
          .onConflictDoNothing({
            target: [budgets.userId, budgets.category, budgets.month],
          });
      }
    });
  } else if (action.action === "bill") {
    await db.transaction(async (tx) => {
      await holdNamedAccount(userId, action.account, tx);
      await holdNamedCategory(userId, action.category, action.direction, tx);
      await tx
        .insert(recurringBills)
        .values({
          id: crypto.randomUUID(),
          userId,
          description: action.description,
          account: action.account,
          category: action.category,
          amount: action.amount,
          direction: action.direction,
          cadence: action.cadence,
          nextDate: action.nextDate,
          anchorDay: Number(action.nextDate.slice(8)),
        });
    });
  } else if (action.action === "editBill") {
    await db.transaction(async (tx) => {
      await holdNamedAccount(userId, action.account, tx);
      await holdNamedCategory(userId, action.category, action.direction, tx);
      const [updated] = await tx
        .update(recurringBills)
        .set({
          description: action.description,
          account: action.account,
          category: action.category,
          amount: action.amount,
          direction: action.direction,
          cadence: action.cadence,
          nextDate: action.nextDate,
          anchorDay: Number(action.nextDate.slice(8)),
        })
        .where(and(eq(recurringBills.userId, userId), eq(recurringBills.id, action.id)))
        .returning({ id: recurringBills.id });
      if (!updated) throw new NotFoundError("That recurring entry is gone.");
    });
  } else if (action.action === "removeBill") {
    await db.delete(recurringBills).where(and(eq(recurringBills.userId, userId), eq(recurringBills.id, action.id)));
  } else if (action.action === "payBill") {
    await db.transaction(async (tx) => {
      const [bill] = await tx
        .select()
        .from(recurringBills)
        .where(and(eq(recurringBills.userId, userId), eq(recurringBills.id, action.id)))
        .for("update");
      if (!bill) throw new NotFoundError("That bill is gone.");
      const direction = bill.direction === "income" ? "income" : "expense";
      const externalId = `bill-${bill.id}-${action.version}`;
      const [existing] = await tx
        .select({ id: transactions.id })
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.externalId, externalId)));
      if (existing) return;
      if (bill.version !== action.version) throw new ConflictError("This bill changed. Refresh and try again.");
      const prefs = await getBookPreferences(userId, tx);
      const today = todayInTimezone(prefs.timezone);
      // Recording an upcoming/early bill happens today so account balances and ledgers reflect it immediately,
      // while overdue bills keep their scheduled date and the next occurrence still advances from `bill.nextDate`.
      const entryDate = bill.nextDate <= today ? bill.nextDate : today;
      const accountId = await holdNamedAccount(userId, bill.account, tx);
      await holdNamedCategory(userId, bill.category, direction, tx);
      await tx
        .insert(transactions)
        .values({
          id: crypto.randomUUID(),
          userId,
          externalId,
          date: entryDate,
          type: direction,
          amount: bill.amount,
          currency: prefs.currency,
          categoryName: bill.category,
          merchant: bill.description,
          account: bill.account,
          accountId,
          source: "recurring",
        });
      await tx
        .update(recurringBills)
        .set({ nextDate: nextOccurrence(bill.nextDate, bill.cadence as BillCadence, bill.anchorDay), version: bill.version + 1 })
        .where(eq(recurringBills.id, bill.id));
    });
  } else if (action.action === "reconcile") {
    const [row] = await db
      .update(transactions)
      .set({ reconciledAt: action.reviewed ? new Date() : null })
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.id, action.id),
          sql`date_trunc('milliseconds', ${transactions.updatedAt}) = ${new Date(action.updatedAt)}`,
        ),
      )
      .returning({ id: transactions.id });
    if (!row) throw new ConflictError("This entry changed. Refresh it before reviewing.");
  } else if (action.action === "saveStudentProfile") {
    await db
      .insert(studentProfiles)
      .values({
        userId,
        sperrkontoProvider: action.sperrkontoProvider,
        sperrkontoBalance: action.sperrkontoBalance,
        sperrkontoMonthlyPayout: action.sperrkontoMonthlyPayout,
        sperrkontoPayoutDay: action.sperrkontoPayoutDay,
        visaRenewalDate: action.visaRenewalDate ?? null,
        jobEmployer: action.jobEmployer,
        jobHourlyRate: action.jobHourlyRate,
        jobMonthlyCap: action.jobMonthlyCap,
        jobAnnualDayLimit: action.jobAnnualDayLimit,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: studentProfiles.userId,
        set: {
          sperrkontoProvider: action.sperrkontoProvider,
          sperrkontoBalance: action.sperrkontoBalance,
          sperrkontoMonthlyPayout: action.sperrkontoMonthlyPayout,
          sperrkontoPayoutDay: action.sperrkontoPayoutDay,
          visaRenewalDate: action.visaRenewalDate ?? null,
          jobEmployer: action.jobEmployer,
          jobHourlyRate: action.jobHourlyRate,
          jobMonthlyCap: action.jobMonthlyCap,
          jobAnnualDayLimit: action.jobAnnualDayLimit,
          updatedAt: new Date(),
        },
      });
  } else if (action.action === "recordSperrkontoPayout") {
    await db.transaction(async (tx) => {
      const [profile] = await tx
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.userId, userId))
        .limit(1)
        .for("update");
      const prefs = await getBookPreferences(userId, tx);
      const today = todayInTimezone(prefs.timezone);
      const payoutAmount = roundMoney(action.amount ?? profile?.sperrkontoMonthlyPayout ?? DEFAULT_STUDENT_PROFILE.sperrkontoMonthlyPayout);
      if (payoutAmount <= 0) return;
      const provider = profile?.sperrkontoProvider || DEFAULT_STUDENT_PROFILE.sperrkontoProvider;
      const category = action.category?.trim() || "Block Account Monthly";
      const accountId = await holdNamedAccount(userId, action.account, tx);
      await holdNamedCategory(userId, category, "income", tx);
      await tx.insert(transactions).values({
        id: crypto.randomUUID(),
        userId,
        externalId: `sperrkonto-${crypto.randomUUID().slice(0, 12)}`,
        date: action.date ?? today,
        type: "income",
        amount: payoutAmount,
        currency: prefs.currency,
        categoryName: category,
        merchant: `${provider} Sperrkonto payout`,
        account: action.account,
        accountId,
        note: "Monthly blocked account disbursement",
        source: "sperrkonto",
      });
      const currentBalance = profile?.sperrkontoBalance ?? 0;
      const nextBalance = Math.max(0, roundMoney(currentBalance - payoutAmount));
      if (profile) {
        await tx
          .update(studentProfiles)
          .set({ sperrkontoBalance: nextBalance, updatedAt: new Date() })
          .where(eq(studentProfiles.userId, userId));
      } else {
        await tx.insert(studentProfiles).values({
          userId,
          ...DEFAULT_STUDENT_PROFILE,
          sperrkontoBalance: nextBalance,
        });
      }
    });
  } else if (action.action === "saveSinkingFund") {
    if (action.id) {
      const [updated] = await db
        .update(sinkingFunds)
        .set({
          name: action.name,
          targetAmount: action.targetAmount,
          savedAmount: action.savedAmount,
          dueDate: action.dueDate,
          cadenceMonths: action.cadenceMonths,
          note: action.note,
          updatedAt: new Date(),
        })
        .where(and(eq(sinkingFunds.userId, userId), eq(sinkingFunds.id, action.id)))
        .returning({ id: sinkingFunds.id });
      if (!updated) throw new NotFoundError("That fund no longer exists.");
    } else {
      await db.insert(sinkingFunds).values({
        id: crypto.randomUUID(),
        userId,
        name: action.name,
        targetAmount: action.targetAmount,
        savedAmount: action.savedAmount,
        dueDate: action.dueDate,
        cadenceMonths: action.cadenceMonths,
        note: action.note,
      });
    }
  } else if (action.action === "contributeSinkingFund") {
    await db.transaction(async (tx) => {
      const [fund] = await tx
        .select()
        .from(sinkingFunds)
        .where(and(eq(sinkingFunds.userId, userId), eq(sinkingFunds.id, action.id)))
        .for("update");
      if (!fund) throw new NotFoundError("That fund no longer exists.");
      const nextSaved = Math.max(0, roundMoney(fund.savedAmount + action.delta));
      await tx
        .update(sinkingFunds)
        .set({ savedAmount: nextSaved, updatedAt: new Date() })
        .where(eq(sinkingFunds.id, fund.id));
    });
  } else if (action.action === "advanceSinkingFund") {
    await db.transaction(async (tx) => {
      const [fund] = await tx
        .select()
        .from(sinkingFunds)
        .where(and(eq(sinkingFunds.userId, userId), eq(sinkingFunds.id, action.id)))
        .for("update");
      if (!fund) throw new NotFoundError("That fund no longer exists.");
      const nextDue = fund.cadenceMonths > 0 ? shiftDueDateMonths(fund.dueDate, fund.cadenceMonths) : fund.dueDate;
      await tx
        .update(sinkingFunds)
        .set({ savedAmount: 0, dueDate: nextDue, updatedAt: new Date() })
        .where(eq(sinkingFunds.id, fund.id));
    });
  } else if (action.action === "removeSinkingFund") {
    await db.delete(sinkingFunds).where(and(eq(sinkingFunds.userId, userId), eq(sinkingFunds.id, action.id)));
  } else if (action.action === "addWorkShift") {
    return db.transaction(async (tx) => {
      const grossAmount = roundMoney(action.hours * action.hourlyRate);
      const shiftId = crypto.randomUUID();
      let loggedTransactionId: string | null = null;
      if (action.logToLedger && action.account && grossAmount > 0) {
        const prefs = await getBookPreferences(userId, tx);
        const category = action.category?.trim() || "Salary";
        const accountId = await holdNamedAccount(userId, action.account, tx);
        await holdNamedCategory(userId, category, "income", tx);
        loggedTransactionId = crypto.randomUUID();
        await tx.insert(transactions).values({
          id: loggedTransactionId,
          userId,
          externalId: `shift-${shiftId}`,
          date: action.date,
          type: "income",
          amount: grossAmount,
          currency: prefs.currency,
          categoryName: category,
          merchant: action.employer,
          account: action.account,
          accountId,
          note: action.note || `${action.hours}h @ ${action.hourlyRate}/h`,
          source: "shift",
        });
      }
      const [saved] = await tx.insert(workShifts).values({
        id: shiftId,
        userId,
        date: action.date,
        employer: action.employer,
        hours: action.hours,
        hourlyRate: action.hourlyRate,
        grossAmount,
        dayType: action.dayType,
        note: action.note,
        loggedTransactionId,
      }).returning();
      return saved;
    });
  } else if (action.action === "logShiftToLedger") {
    await db.transaction(async (tx) => {
      const [shift] = await tx
        .select()
        .from(workShifts)
        .where(and(eq(workShifts.userId, userId), eq(workShifts.id, action.id)))
        .for("update");
      if (!shift) throw new NotFoundError("That shift no longer exists.");
      if (shift.loggedTransactionId || shift.grossAmount <= 0) return;
      const prefs = await getBookPreferences(userId, tx);
      const category = action.category?.trim() || "Salary";
      const accountId = await holdNamedAccount(userId, action.account, tx);
      await holdNamedCategory(userId, category, "income", tx);
      const txId = crypto.randomUUID();
      await tx.insert(transactions).values({
        id: txId,
        userId,
        externalId: `shift-${shift.id}`,
        date: shift.date,
        type: "income",
        amount: shift.grossAmount,
        currency: prefs.currency,
        categoryName: category,
        merchant: shift.employer,
        account: action.account,
        accountId,
        note: shift.note || `${shift.hours}h @ ${shift.hourlyRate}/h`,
        source: "shift",
      });
      await tx.update(workShifts).set({ loggedTransactionId: txId }).where(eq(workShifts.id, shift.id));
    });
  } else if (action.action === "removeWorkShift") {
    await db.delete(workShifts).where(and(eq(workShifts.userId, userId), eq(workShifts.id, action.id)));
  }
}
