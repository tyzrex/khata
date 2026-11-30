/**
 * The share book repository.
 *
 * Split by concern rather than by table: `permissions` decides who may act,
 * `read` and `expenses`/`settlements`/`groups`/`people` do the work, and
 * `activity` renders a committed write into something a person can read. The
 * barrel below is explicit rather than `export *` so a duplicate name across two
 * modules is a compile error instead of a silently dropped export.
 */

export type {
  ActiveInviteDto,
  BalanceScope,
  DebtDto,
  ExpenseCommentDto,
  ExpenseDto,
  ExpensePayerDto,
  ExpenseRevisionDto,
  ExpenseRevisionSnapshot,
  GroupKind,
  JoinedGroup,
  PersonDto,
  Scope,
  SettlementDto,
  SettlementInput,
  SharedExpenseInput,
  SharedWriteActivity,
  ShareBook,
} from "@/db/shares/types";

export { groupLabel, type GroupLabel } from "@/db/shares/names";

// read
export { findSharedExpense, getShareBook } from "@/db/shares/read";
export { ensureSelf } from "@/db/shares/people";
export { listExpenseComments } from "@/db/shares/comments";

// writes
export { createPerson, deletePerson, renamePerson, setPaymentDetails } from "@/db/shares/people";
export { createGroup, deleteGroup, ensureDirectGroup, leaveGroup, updateGroup } from "@/db/shares/groups";
export { createSharedExpense, deleteSharedExpense, updateSharedExpense } from "@/db/shares/expenses";
export { createSettlement, deleteSettlement, updateSettlement } from "@/db/shares/settlements";
export { addExpenseComment, deleteExpenseComment } from "@/db/shares/comments";
export { describeSharedWrite } from "@/db/shares/activity";
export { seedSampleBook } from "@/db/shares/seed";