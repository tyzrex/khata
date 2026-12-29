import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "@/db/auth-schema";
import type { ExpenseItem } from "@/lib/itemized-split";
import type { ExpensePayer } from "@/lib/split";
import type { AgentScope } from "@/lib/agent-permissions";
import type { TransactionReceiptData } from "@/lib/receipt-parser";

export * from "@/db/auth-schema";

const ownerId = () => text("user_id").notNull().references(() => user.id, { onDelete: "cascade" });
const linkedUserId = () => text("linked_user_id").references(() => user.id, { onDelete: "set null" });

export const categories = pgTable(
  "categories",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    color: text("color").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("categories_user_name_unique").on(table.userId, table.name).nullsNotDistinct(),
    index("categories_user_idx").on(table.userId),
  ],
);

/** Banks, wallets and cash. Names remain on API rows for compatibility; stable
 * IDs bind bank movements and journal asset accounts to the owner's account.
 * Opening balances represent holdings before the first recorded transaction.
 */
export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    openingBalance: numeric("opening_balance", { precision: 14, scale: 2, mode: "number" }).notNull().default(0),
    currency: text("currency"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("accounts_user_name_unique").on(table.userId, table.name).nullsNotDistinct(),
    index("accounts_user_idx").on(table.userId),
  ],
);

export const transactions = pgTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    externalId: text("external_id"),
    refundOfId: text("refund_of_id").references((): AnyPgColumn => transactions.id),
    date: date("date", { mode: "string" }).notNull(),
    type: text("type").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
    /** The currency the amount was typed in. `amount` is always the NPR value. */
    currency: text("currency").notNull().default("NPR"),
    /** What was typed, in `currency`. Null when the entry is plain NPR. */
    foreignAmount: numeric("foreign_amount", { precision: 14, scale: 2, mode: "number" }),
    /** NPR per one unit of `currency`, as the person entered it. Null for NPR. */
    fxRate: numeric("fx_rate", { precision: 18, scale: 6, mode: "number" }),
    categoryName: text("category_name").notNull(),
    merchant: text("merchant").notNull(),
    account: text("account").notNull(),
    accountId: text("account_id").references(() => accounts.id, { onDelete: "restrict" }),
    destinationAccount: text("destination_account"),
    destinationAccountId: text("destination_account_id").references(() => accounts.id, { onDelete: "restrict" }),
    transferDirection: text("transfer_direction").notNull().default("in"),
    reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
    bankLineKey: text("bank_line_key"),
    bankLegacyKey: text("bank_legacy_key"),
    bankBookedDate: date("bank_booked_date", { mode: "string" }),
    note: text("note").notNull().default(""),
    receiptData: jsonb("receipt_data").$type<TransactionReceiptData | null>(),
    /** Number of consecutive months to spread this expense across in budget tracking (1 = this month only). */
    budgetMonths: integer("budget_months").notNull().default(1),
    source: text("source").notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("transactions_user_external_unique").on(table.userId, table.externalId).nullsNotDistinct(),
    index("transactions_refund_idx").on(table.refundOfId),
    unique("transactions_bank_line_unique").on(table.userId, table.accountId, table.bankLineKey),
    index("transactions_bank_legacy_idx").on(table.userId, table.accountId, table.bankLegacyKey),
    index("transactions_user_idx").on(table.userId),
    index("transactions_date_idx").on(table.date),
    index("transactions_type_idx").on(table.type),
    index("transactions_category_idx").on(table.categoryName),
    index("transactions_account_idx").on(table.userId, table.account),
  ],
);

export const people = pgTable(
  "people",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    isSelf: boolean("is_self").notNull().default(false),
    linkedUserId: linkedUserId(),
    /** Where to send money: shown as a GiroCode and copyable IBAN when settling up. */
    iban: text("iban"),
    /** PayPal.me handle, without the domain. */
    paypal: text("paypal"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("people_user_idx").on(table.userId), index("people_linked_user_idx").on(table.linkedUserId)],
);

export const groups = pgTable(
  "groups",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    /** "group" is a normal named group. "direct" is the hidden two-person book behind a friendship. */
    kind: text("kind").notNull().default("group"),
    simplifyDebts: boolean("simplify_debts").notNull().default(true),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("groups_user_idx").on(table.userId)],
);

export const groupMembers = pgTable(
  "group_members",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    personId: text("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.personId] })],
);

export const sharedExpenses = pgTable(
  "shared_expenses",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    groupId: text("group_id").references(() => groups.id, { onDelete: "set null" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    updatedByUserId: text("updated_by_user_id").references(() => user.id, { onDelete: "set null" }),
    version: integer("version").notNull().default(1),
    description: text("description").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
    currency: text("currency").notNull().default("NPR"),
    foreignAmount: numeric("foreign_amount", { precision: 14, scale: 2, mode: "number" }),
    fxRate: numeric("fx_rate", { precision: 18, scale: 6, mode: "number" }),
    paidById: text("paid_by_id")
      .notNull()
      .references(() => people.id, { onDelete: "restrict" }),
    payers: jsonb("payers").$type<ExpensePayer[]>(),
    splitMode: text("split_mode").notNull(),
    items: jsonb("items").$type<ExpenseItem[]>(),
    /** One of `SHARED_CATEGORIES`, or null when the author did not pick one. */
    category: text("category"),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("shared_expenses_user_idx").on(table.userId),
    index("shared_expenses_date_idx").on(table.date),
    index("shared_expenses_group_idx").on(table.groupId),
  ],
);

export const sharedExpenseRevisions = pgTable(
  "shared_expense_revisions",
  {
    id: text("id").primaryKey(),
    // Intentionally not a foreign key: deleting an expense must not erase its audit history.
    expenseId: text("expense_id").notNull(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    groupId: text("group_id"),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    actorName: text("actor_name").notNull(),
    action: text("action").notNull(),
    version: integer("version").notNull(),
    snapshot: jsonb("snapshot")
      .$type<{
        description: string;
        amount: number;
        date: string;
        paidByName: string;
        splitMode: string;
        note: string;
        items?: ExpenseItem[] | null;
        payers?: ExpensePayer[] | null;
        currency?: string;
        foreignAmount?: number | null;
        fxRate?: number | null;
      }>()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("shared_expense_revisions_action_check", sql`${table.action} in ('updated', 'deleted')`),
    index("shared_expense_revisions_expense_created_idx").on(table.expenseId, table.createdAt),
    index("shared_expense_revisions_owner_idx").on(table.ownerUserId),
    index("shared_expense_revisions_group_idx").on(table.groupId),
  ],
);

export const sharedSplits = pgTable(
  "shared_splits",
  {
    expenseId: text("expense_id")
      .notNull()
      .references(() => sharedExpenses.id, { onDelete: "cascade" }),
    personId: text("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "restrict" }),
    amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
    weight: numeric("weight", { precision: 14, scale: 4, mode: "number" }),
  },
  (table) => [primaryKey({ columns: [table.expenseId, table.personId] })],
);

export const sharedExpenseComments = pgTable(
  "shared_expense_comments",
  {
    id: text("id").primaryKey(),
    expenseId: text("expense_id")
      .notNull()
      .references(() => sharedExpenses.id, { onDelete: "cascade" }),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    authorUserId: text("author_user_id").references(() => user.id, { onDelete: "set null" }),
    authorName: text("author_name").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("shared_expense_comments_expense_created_idx").on(table.expenseId, table.createdAt),
    index("shared_expense_comments_owner_idx").on(table.ownerUserId),
  ],
);

export const expenseTransactions = pgTable(
  "expense_transactions",
  {
    expenseId: text("expense_id")
      .notNull()
      .references(() => sharedExpenses.id, { onDelete: "cascade" }),
    transactionId: text("transaction_id")
      .notNull()
      .unique()
      .references(() => transactions.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.expenseId, table.transactionId] })],
);

export const settlements = pgTable(
  "settlements",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    groupId: text("group_id").references(() => groups.id, { onDelete: "set null" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    updatedByUserId: text("updated_by_user_id").references(() => user.id, { onDelete: "set null" }),
    version: integer("version").notNull().default(1),
    fromPersonId: text("from_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "restrict" }),
    toPersonId: text("to_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "restrict" }),
    amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
    currency: text("currency").notNull().default("NPR"),
    foreignAmount: numeric("foreign_amount", { precision: 14, scale: 2, mode: "number" }),
    fxRate: numeric("fx_rate", { precision: 18, scale: 6, mode: "number" }),
    date: date("date", { mode: "string" }).notNull(),
    note: text("note").notNull().default(""),
    transactionId: text("transaction_id")
      .unique()
      .references(() => transactions.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("settlements_user_idx").on(table.userId), index("settlements_date_idx").on(table.date)],
);

export const groupInvites = pgTable(
  "group_invites",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    creatorUserId: text("creator_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    inviteeEmail: text("invitee_email"),
    personId: text("person_id").references(() => people.id, { onDelete: "set null" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedByUserId: text("accepted_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("group_invites_group_idx").on(table.groupId), index("group_invites_token_idx").on(table.token)],
);

export const groupUserAccess = pgTable(
  "group_user_access",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.userId] }), index("group_user_access_user_idx").on(table.userId)],
);

/** Devices a person enabled for Web Push. One row per browser subscription; the endpoint moves between accounts when claimed. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    failureCount: integer("failure_count").notNull().default(0),
  },
  (table) => [index("push_subscriptions_user_idx").on(table.userId)],
);

export const notificationPreferences = pgTable("notification_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  expenseActivity: boolean("expense_activity").notNull().default(true),
  settlementActivity: boolean("settlement_activity").notNull().default(true),
  showAmounts: boolean("show_amounts").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A durable record of something that happened to an account, for the in-app feed.
 *
 * Written for every recipient of a shared write regardless of whether Web Push is
 * configured: `sendSharedActivityPush` returns early when the VAPID keys are
 * missing, so gating these inserts on delivery would leave the feed empty on every
 * deployment that has not set them. `dedupeKey` is unique so a retried or replayed
 * fan-out cannot duplicate a row.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    detail: text("detail").notNull(),
    url: text("url"),
    amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }),
    /** `<userId>:<eventKey>`. The unique index is what makes every insert idempotent. */
    dedupeKey: text("dedupe_key").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("notifications_dedupe_key_uidx").on(table.dedupeKey),
    index("notifications_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    /** The first characters of the key, shown so a person can tell keys apart. */
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    scopes: jsonb("scopes").$type<AgentScope[]>().notNull().default(["read", "write", "delete"]),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (table) => [index("api_keys_user_idx").on(table.userId)],
);

/** Per-bot mutation history. No tokens or request bodies. */
export const agentOperations = pgTable("agent_operations", {
  id: text("id").primaryKey(), userId: ownerId(),
  apiKeyId: text("api_key_id").references(() => apiKeys.id, { onDelete: "set null" }),
  agentName: text("agent_name").notNull(), tool: text("tool").notNull(),
  status: text("status").notNull().default("pending"), targetId: text("target_id"),
  replayed: boolean("replayed").notNull().default(false), errorStatus: integer("error_status"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => [index("agent_operations_user_created_idx").on(table.userId, table.createdAt)]);

/**
 * A write that must not happen twice. A bot retrying after a timeout, or a double-click,
 * sends the same key; the first request claims it and stores its answer, and every later
 * one gets that answer back instead of adding a second expense.
 */
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    userId: ownerId(),
    /** Scope and caller's key together, so an expense and a payment may reuse the same string. */
    key: text("key").notNull(),
    /** Hash of the request body, so reusing a key for a different request is an error rather than a stale answer. */
    fingerprint: text("fingerprint").notNull(),
    /** The finished response. Null while the first request is still running. */
    response: jsonb("response"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.key] }), index("idempotency_keys_created_idx").on(table.createdAt)],
);

export type CategoryRow = typeof categories.$inferSelect;
export type TransactionRow = typeof transactions.$inferSelect;

/** Append-only balanced journal; database triggers cover every transaction writer. */
export const journalTransactions = pgTable("journal_transactions", {
  id: text("id").primaryKey(),
  userId: ownerId(),
  sourceId: text("source_id").notNull(),
  action: text("action").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  description: text("description").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("journal_user_created_idx").on(table.userId, table.createdAt)]);

export const journalPostings = pgTable("journal_postings", {
  id: text("id").primaryKey(),
  journalId: text("journal_id").notNull().references(() => journalTransactions.id, { onDelete: "cascade" }),
  accountKey: text("account_key").notNull(),
  amount: numeric("amount", { precision: 16, scale: 2, mode: "number" }).notNull(),
}, (table) => [index("journal_postings_journal_idx").on(table.journalId)]);

export const budgets = pgTable("budgets", {
  id: text("id").primaryKey(), userId: ownerId(),
  category: text("category").notNull(),
  month: date("month", { mode: "string" }).notNull(),
  amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
  /** Number of consecutive months this budget limit covers (1 = monthly, 3 = quarterly, etc.). */
  spanMonths: integer("span_months").notNull().default(1),
}, (table) => [unique("budgets_user_category_month").on(table.userId, table.category, table.month)]);

export const recurringBills = pgTable("recurring_bills", {
  id: text("id").primaryKey(), userId: ownerId(),
  description: text("description").notNull(),
  category: text("category").notNull(),
  account: text("account").notNull(),
  amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
  /** "income" for scheduled money coming in, "expense" for bills going out. */
  direction: text("direction").notNull().default("expense"),
  nextDate: date("next_date", { mode: "string" }).notNull(),
  cadence: text("cadence").notNull(),
  anchorDay: integer("anchor_day").notNull().default(1),
  version: integer("version").notNull().default(1),
});

/** Per-book localization: base currency, number formatting locale, and reporting timezone. */
export const bookPreferences = pgTable("book_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  currency: text("currency").notNull().default("EUR"),
  locale: text("locale").notNull().default("de-DE"),
  timezone: text("timezone").notNull().default("Europe/Berlin"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Bring-your-own-key AI vision settings for receipt scanning, encrypted at rest. */
export const receiptReaderConfigs = pgTable("receipt_reader_configs", {
  id: text("id").primaryKey(),
  userId: ownerId(),
  name: text("name").notNull(),
  provider: text("provider").notNull(),
  model: text("model"),
  encryptedKey: text("encrypted_key").notNull(),
  keyHint: text("key_hint").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("receipt_reader_configs_user_idx").on(table.userId, table.sortOrder, table.createdAt)]);

/** Items currently in the user's home pantry/fridge, used to guide shopping & AI basket suggestions. */
export const pantryItems = pgTable(
  "pantry_items",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 3, mode: "number" }).notNull().default(1),
    unit: text("unit"),
    status: text("status").notNull().default("stocked"),
    category: text("category").notNull().default("pantry"),
    source: text("source").notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("pantry_items_user_normalized_unique").on(table.userId, table.normalizedName),
    index("pantry_items_user_idx").on(table.userId, table.status, table.updatedAt),
  ],
);

/** Digital pre-trip shopping basket items with estimated price and cheapest/preferred store. */
export const shoppingBasketItems = pgTable(
  "shopping_basket_items",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 3, mode: "number" }).notNull().default(1),
    unit: text("unit"),
    estimatedPrice: numeric("estimated_price", { precision: 14, scale: 2, mode: "number" }),
    preferredStore: text("preferred_store"),
    checked: boolean("checked").notNull().default(false),
    source: text("source").notNull().default("manual"),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("shopping_basket_user_idx").on(table.userId, table.checked, table.createdAt)],
);

/** User-defined canonical names & grocery categories so store variants compare together. */
export const groceryProductAliases = pgTable(
  "grocery_product_aliases",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    sourceKey: text("source_key").notNull(),
    canonicalName: text("canonical_name").notNull(),
    category: text("category"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("grocery_aliases_user_source_unique").on(table.userId, table.sourceKey)],
);

/** Student-in-Germany settings: Sperrkonto (blocked account) & job tracker defaults. */
export const studentProfiles = pgTable("student_profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  sperrkontoProvider: text("sperrkonto_provider").notNull().default("Expatrio"),
  sperrkontoBalance: numeric("sperrkonto_balance", { precision: 14, scale: 2, mode: "number" }).notNull().default(0),
  sperrkontoMonthlyPayout: numeric("sperrkonto_monthly_payout", { precision: 14, scale: 2, mode: "number" }).notNull().default(992),
  sperrkontoPayoutDay: integer("sperrkonto_payout_day").notNull().default(1),
  visaRenewalDate: date("visa_renewal_date", { mode: "string" }),
  jobEmployer: text("job_employer").notNull().default(""),
  jobHourlyRate: numeric("job_hourly_rate", { precision: 10, scale: 2, mode: "number" }).notNull().default(13.9),
  jobMonthlyCap: numeric("job_monthly_cap", { precision: 14, scale: 2, mode: "number" }).notNull().default(603),
  jobAnnualDayLimit: integer("job_annual_day_limit").notNull().default(140),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Semester & sinking-fund buckets (Semesterbeitrag, GEZ, flights, visa fees, Nebenkosten). */
export const sinkingFunds = pgTable(
  "sinking_funds",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    targetAmount: numeric("target_amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
    savedAmount: numeric("saved_amount", { precision: 14, scale: 2, mode: "number" }).notNull().default(0),
    dueDate: date("due_date", { mode: "string" }).notNull(),
    /** 0 = one-time goal, 3 = quarterly (GEZ), 6 = semester (Semesterbeitrag), 12 = yearly. */
    cadenceMonths: integer("cadence_months").notNull().default(0),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("sinking_funds_user_due_idx").on(table.userId, table.dueDate)],
);

/** Student job shifts for earnings tracking and the 140 full / 280 half visa work-day rule. */
export const workShifts = pgTable(
  "work_shifts",
  {
    id: text("id").primaryKey(),
    userId: ownerId(),
    date: date("date", { mode: "string" }).notNull(),
    employer: text("employer").notNull(),
    hours: numeric("hours", { precision: 6, scale: 2, mode: "number" }).notNull(),
    hourlyRate: numeric("hourly_rate", { precision: 10, scale: 2, mode: "number" }).notNull(),
    grossAmount: numeric("gross_amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
    /** "half" (<=4h, 0.5 day), "full" (>4h, 1.0 day), or "exempt" (university HiWi / studentische Nebentätigkeit). */
    dayType: text("day_type").notNull().default("half"),
    note: text("note").notNull().default(""),
    loggedTransactionId: text("logged_transaction_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("work_shifts_user_date_idx").on(table.userId, table.date)],
);

// Better Auth and application limits have different windows and eviction rules.
export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

export const requestLimits = pgTable("request_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => [index("request_limits_expiry_idx").on(table.expiresAt)]);

/** Read-only, revocable snapshots of one-off bills. The link token itself is never stored. */
export const quickSplits = pgTable("quick_splits", {
  id: text("id").primaryKey(),
  userId: ownerId(),
  tokenHash: text("token_hash").notNull().unique(),
  bill: jsonb("bill").$type<import("@/lib/quick-split").QuickSplitResult>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("quick_splits_user_idx").on(table.userId)]);
