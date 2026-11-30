import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { sharedExpenseComments, sharedExpenses, sharedSplits } from "@/db/schema";
import { displayName, groupLabel, iso } from "@/db/shares/names";
import { rowScope } from "@/db/shares/permissions";
import type { ExpenseCommentDto } from "@/db/shares/types";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { notifySharedWrite } from "@/server/push";

export async function listExpenseComments(actorId: string, expenseId: string): Promise<ExpenseCommentDto[]> {
  const db = getDb();
  const [expense] = await db.select().from(sharedExpenses).where(eq(sharedExpenses.id, expenseId)).limit(1);
  const scope = expense ? await rowScope(actorId, expense) : null;
  if (!expense || !scope) throw new NotFoundError("That shared expense is not in the book.");

  const rows = await db
    .select()
    .from(sharedExpenseComments)
    .where(eq(sharedExpenseComments.expenseId, expenseId))
    .orderBy(asc(sharedExpenseComments.createdAt));

  return rows.map((row) => ({
    id: row.id,
    expenseId: row.expenseId,
    authorUserId: row.authorUserId,
    authorName: row.authorName,
    body: row.body,
    createdAt: iso(row.createdAt),
    canDelete: scope.isOwner || row.authorUserId === actorId,
  }));
}

export async function addExpenseComment(actorId: string, expenseId: string, body: string): Promise<ExpenseCommentDto> {
  const db = getDb();
  const [expense] = await db.select().from(sharedExpenses).where(eq(sharedExpenses.id, expenseId)).limit(1);
  const scope = expense ? await rowScope(actorId, expense) : null;
  if (!expense || !scope) throw new NotFoundError("That shared expense is not in the book.");

  const authorName = await displayName(actorId);
  const id = crypto.randomUUID();
  const now = new Date();
  await db.insert(sharedExpenseComments).values({
    id,
    expenseId: expense.id,
    ownerUserId: expense.userId,
    authorUserId: actorId,
    authorName,
    body,
    createdAt: now,
  });

  const [group, splits] = await Promise.all([
    expense.groupId ? groupLabel(expense.userId, expense.groupId) : Promise.resolve(null),
    db.select({ personId: sharedSplits.personId }).from(sharedSplits).where(eq(sharedSplits.expenseId, expense.id)),
  ]);
  const preview = body.length > 80 ? `${body.slice(0, 77)}…` : body;
  notifySharedWrite({
    actorId,
    ownerId: expense.userId,
    groupId: expense.groupId,
    personIds: [
      ...new Set([
        expense.paidById,
        ...(expense.payers?.map((payer) => payer.personId) ?? []),
        ...splits.map((split) => split.personId),
      ]),
    ],
    activity: {
      kind: "comment",
      action: "commented",
      commentId: id,
      actorName: authorName,
      description: expense.description,
      preview,
      amount: expense.amount,
      title: group?.title ?? "Shared expense",
      url: group?.path ?? "/friends",
      tag: `khata-expense-${expense.id}`,
    },
  });

  return {
    id,
    expenseId: expense.id,
    authorUserId: actorId,
    authorName,
    body,
    createdAt: now.toISOString(),
    canDelete: true,
  };
}

export async function deleteExpenseComment(actorId: string, expenseId: string, commentId: string): Promise<void> {
  const db = getDb();
  const [expense] = await db.select().from(sharedExpenses).where(eq(sharedExpenses.id, expenseId)).limit(1);
  const scope = expense ? await rowScope(actorId, expense) : null;
  if (!expense || !scope) throw new NotFoundError("That shared expense is not in the book.");

  const [comment] = await db
    .select()
    .from(sharedExpenseComments)
    .where(and(eq(sharedExpenseComments.id, commentId), eq(sharedExpenseComments.expenseId, expenseId)))
    .limit(1);
  if (!comment) throw new NotFoundError("That comment was not found.");
  if (!scope.isOwner && comment.authorUserId !== actorId) {
    throw new ForbiddenError("You can only delete your own comments.");
  }

  await db.delete(sharedExpenseComments).where(eq(sharedExpenseComments.id, commentId));
}
