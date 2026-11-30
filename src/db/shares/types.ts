import type { ExpensePayer, SplitMode } from "@/lib/split";
import type { ExpenseItem } from "@/lib/itemized-split";

/**
 * The shapes a share book is read as.
 *
 * These are the contract between the repositories and everything above them: the
 * browser app renders them, and the agent API reshapes them into sentences. One
 * definition each, so the two readers cannot describe the same row differently.
 */

/** Someone in a book. `isSelf` is the owner's row, or the member's row of themselves in someone else's. */
export type PersonDto = {
  id: string;
  name: string;
  isSelf: boolean;
  linkedUserId: string | null;
  /** Only filled where the reader may see it: their own book, or a joined group's owner. */
  iban?: string | null;
  paypal?: string | null;
};

export type DebtDto = {
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  amount: number;
};

export type BalanceScope = {
  youOwe: DebtDto[];
  youAreOwed: DebtDto[];
  others: DebtDto[];
  simplified: DebtDto[];
};

export type ExpenseCommentDto = {
  id: string;
  expenseId: string;
  authorUserId: string | null;
  authorName: string;
  body: string;
  createdAt: string;
  canDelete: boolean;
};

export type ExpensePayerDto = {
  personId: string;
  name: string;
  amount: number;
};

export type ExpenseRevisionSnapshot = {
  items?: ExpenseItem[] | null;
  payers?: ExpensePayer[] | null;
  currency?: string;
  foreignAmount?: number | null;
  fxRate?: number | null;
  description: string;
  amount: number;
  date: string;
  paidByName: string;
  splitMode: string;
  note: string;
};

export type ExpenseRevisionDto = {
  actorName: string;
  action: "updated" | "deleted";
  version: number;
  createdAt: string;
  snapshot: ExpenseRevisionSnapshot;
};

export type ExpenseDto = {
  items?: ExpenseItem[] | null;
  id: string;
  groupId: string | null;
  groupName: string | null;
  description: string;
  date: string;
  amount: number;
  currency?: string;
  foreignAmount?: number | null;
  fxRate?: number | null;
  paidById: string;
  paidByName: string;
  payers?: ExpensePayerDto[] | null;
  splitMode: SplitMode;
  /** A suggested shared label, a short name the group chose, or null when unset. */
  category: string | null;
  note: string;
  createdByName: string | null;
  updatedByName: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  revisions: ExpenseRevisionDto[];
  comments?: ExpenseCommentDto[];
  splits: { personId: string; name: string; amount: number; weight: number | null }[];
  transactionIds: string[];
};

export type SettlementDto = {
  id: string;
  groupId: string | null;
  groupName: string | null;
  fromPersonId: string;
  toPersonId: string;
  fromName: string;
  toName: string;
  amount: number;
  currency?: string;
  foreignAmount?: number | null;
  fxRate?: number | null;
  date: string;
  note: string;
  createdByName: string | null;
  updatedByName: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  transaction: { id: string; merchant: string; amount: number; account: string; date: string; type: string } | null;
};

export type GroupKind = "group" | "direct";

export type JoinedGroup = {
  id: string;
  name: string;
  kind: GroupKind;
  simplifyDebts: boolean;
  archivedAt: string | null;
  ownerName: string;
  members: PersonDto[];
  people: PersonDto[];
  self: PersonDto;
  balances: BalanceScope;
  expenses: ExpenseDto[];
  settlements: SettlementDto[];
};

export type ActiveInviteDto = {
  id: string;
  groupId: string;
  personId: string | null;
  email: string | null;
  token: string;
  expiresAt: string;
  createdAt: string;
};

export type ShareBook = {
  self: PersonDto;
  people: PersonDto[];
  groups: {
    id: string;
    name: string;
    kind: GroupKind;
    simplifyDebts: boolean;
    archivedAt: string | null;
    members: PersonDto[];
    balances: BalanceScope;
  }[];
  joinedGroups: JoinedGroup[];
  invites?: ActiveInviteDto[];
  overall: BalanceScope;
  expenses: ExpenseDto[];
  settlements: SettlementDto[];
  links: {
    transactionId: string;
    kind: "settlement" | "expense";
    title: string;
    shareAmount: number;
    bankAmount: number | null;
    detail: string;
  }[];
};

/** Who a row belongs to, and whether the actor is that owner. */
export type Scope = { ownerId: string; isOwner: boolean };


export type SharedWriteActivity =
  | {
      kind: "expense";
      action: "added" | "updated" | "deleted";
      expenseId: string;
    }
  | {
      kind: "settlement";
      action: "recorded" | "updated" | "deleted";
      settlementId: string;
    };

export type SharedExpenseInput = {
  items?: ExpenseItem[] | null;
  payers?: ExpensePayer[] | null;
  currency?: string;
  foreignAmount?: number | null;
  fxRate?: number | null;
  description: string;
  date: string;
  amount: number;
  paidById: string;
  groupId?: string | null;
  splitMode: SplitMode;
  /** A suggested shared label, a short name the group chose, or null. A shared entry never takes a private ledger category. */
  category?: string | null;
  note: string;
  participants: { personId: string; amount?: number; weight?: number }[];
  /** Bank lines this expense is linked to. Only the ledger's owner may set them. */
  transactionIds: string[];
  /** The version the editor opened. Required to update, absent to create. */
  version?: number;
};

export type SettlementInput = {
  fromPersonId: string;
  toPersonId: string;
  amount: number;
  currency?: string;
  foreignAmount?: number | null;
  fxRate?: number | null;
  date: string;
  groupId?: string | null;
  note: string;
  transactionId?: string | null;
  version?: number;
};
