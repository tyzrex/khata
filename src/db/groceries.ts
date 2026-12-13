import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { groceryProductAliases, pantryItems, shoppingBasketItems } from "@/db/schema";
import {
  classifyGroceryCategory,
  normalizeGroceryCategory,
  normalizeGroceryName,
  PANTRY_STATUSES,
  type GroceryAlias,
  type GroceryCategory,
  type PantryItem,
  type PantryStatus,
  type ShoppingBasketItem,
} from "@/lib/grocery";
import { NotFoundError } from "@/server/errors";

function toPantryItem(row: typeof pantryItems.$inferSelect): PantryItem {
  const status = (PANTRY_STATUSES as readonly string[]).includes(row.status)
    ? (row.status as PantryStatus)
    : "stocked";
  const category = normalizeGroceryCategory(row.category, "daily_foods");
  return {
    id: row.id,
    name: row.name,
    normalizedName: row.normalizedName,
    quantity: Number(row.quantity),
    unit: row.unit,
    status,
    category,
    source: row.source,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toBasketItem(row: typeof shoppingBasketItems.$inferSelect): ShoppingBasketItem {
  return {
    id: row.id,
    name: row.name,
    normalizedName: row.normalizedName,
    quantity: Number(row.quantity),
    unit: row.unit,
    estimatedPrice: row.estimatedPrice == null ? null : Number(row.estimatedPrice),
    preferredStore: row.preferredStore,
    checked: row.checked,
    source: row.source,
    note: row.note,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toAlias(row: typeof groceryProductAliases.$inferSelect): GroceryAlias {
  return {
    id: row.id,
    sourceKey: row.sourceKey,
    canonicalName: row.canonicalName,
    category: row.category,
  };
}

export async function getGroceryWorkspace(userId: string, db = getDb()) {
  const [pantryRows, basketRows, aliasRows] = await Promise.all([
    db.select().from(pantryItems).where(eq(pantryItems.userId, userId)).orderBy(desc(pantryItems.updatedAt)),
    db
      .select()
      .from(shoppingBasketItems)
      .where(eq(shoppingBasketItems.userId, userId))
      .orderBy(shoppingBasketItems.checked, desc(shoppingBasketItems.updatedAt)),
    db.select().from(groceryProductAliases).where(eq(groceryProductAliases.userId, userId)),
  ]);

  return {
    pantry: pantryRows.map(toPantryItem),
    basket: basketRows.map(toBasketItem),
    aliases: aliasRows.map(toAlias),
  };
}

export async function upsertPantryItems(
  userId: string,
  items: {
    name: string;
    quantity?: number;
    unit?: string | null;
    status?: PantryStatus;
    category?: GroceryCategory;
    source?: "manual" | "receipt" | "ai";
  }[],
  db = getDb(),
): Promise<PantryItem[]> {
  const now = new Date();
  const saved: PantryItem[] = [];
  for (const raw of items) {
    const cleanName = raw.name.trim().replace(/\s+/g, " ").slice(0, 160);
    const normalizedName = normalizeGroceryName(cleanName);
    if (!cleanName || !normalizedName) continue;
    const category = raw.category ?? classifyGroceryCategory(cleanName);
    const status = raw.status ?? "stocked";
    const quantity = raw.quantity && raw.quantity > 0 ? raw.quantity : 1;
    const unit = raw.unit?.trim().slice(0, 20) || null;
    const source = raw.source ?? "manual";

    const [row] = await db
      .insert(pantryItems)
      .values({
        id: crypto.randomUUID(),
        userId,
        name: cleanName,
        normalizedName,
        quantity,
        unit,
        status,
        category,
        source,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [pantryItems.userId, pantryItems.normalizedName],
        set: {
          name: cleanName,
          quantity,
          unit,
          status,
          category,
          source,
          updatedAt: now,
        },
      })
      .returning();
    if (row) saved.push(toPantryItem(row));
  }
  return saved;
}

export async function updatePantryItem(
  userId: string,
  id: string,
  patch: {
    name?: string;
    quantity?: number;
    unit?: string | null;
    status?: PantryStatus;
    category?: GroceryCategory;
  },
  db = getDb(),
): Promise<PantryItem> {
  const [existing] = await db
    .select()
    .from(pantryItems)
    .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId)))
    .limit(1);
  if (!existing) throw new NotFoundError("Pantry item not found.");

  const nextName = patch.name !== undefined ? patch.name.trim().replace(/\s+/g, " ").slice(0, 160) : existing.name;
  const normalizedName = normalizeGroceryName(nextName) || existing.normalizedName;
  const [updated] = await db
    .update(pantryItems)
    .set({
      name: nextName || existing.name,
      normalizedName,
      quantity: patch.quantity ?? existing.quantity,
      unit: patch.unit !== undefined ? patch.unit?.trim().slice(0, 20) || null : existing.unit,
      status: patch.status ?? existing.status,
      category: patch.category ?? existing.category,
      updatedAt: new Date(),
    })
    .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId)))
    .returning();
  if (!updated) throw new NotFoundError("Pantry item not found.");
  return toPantryItem(updated);
}

export async function deletePantryItem(userId: string, id: string, db = getDb()): Promise<void> {
  const deleted = await db
    .delete(pantryItems)
    .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId)))
    .returning({ id: pantryItems.id });
  if (deleted.length === 0) throw new NotFoundError("Pantry item not found.");
}

export async function addBasketItems(
  userId: string,
  items: {
    name: string;
    quantity?: number;
    unit?: string | null;
    estimatedPrice?: number | null;
    preferredStore?: string | null;
    source?: "manual" | "pantry" | "ai";
    note?: string;
  }[],
  db = getDb(),
): Promise<ShoppingBasketItem[]> {
  const now = new Date();
  const existingRows = await db
    .select()
    .from(shoppingBasketItems)
    .where(and(eq(shoppingBasketItems.userId, userId), eq(shoppingBasketItems.checked, false)));
  const byNorm = new Map(existingRows.map((row) => [row.normalizedName, row]));

  const saved: ShoppingBasketItem[] = [];
  for (const raw of items) {
    const cleanName = raw.name.trim().replace(/\s+/g, " ").slice(0, 160);
    const normalizedName = normalizeGroceryName(cleanName);
    if (!cleanName || !normalizedName) continue;
    const qty = raw.quantity && raw.quantity > 0 ? raw.quantity : 1;
    const unit = raw.unit?.trim().slice(0, 20) || null;
    const match = byNorm.get(normalizedName);

    if (match) {
      const [updated] = await db
        .update(shoppingBasketItems)
        .set({
          quantity: raw.quantity ?? match.quantity,
          unit: unit ?? match.unit,
          estimatedPrice: raw.estimatedPrice !== undefined ? raw.estimatedPrice : match.estimatedPrice,
          preferredStore: raw.preferredStore !== undefined ? raw.preferredStore : match.preferredStore,
          note: raw.note !== undefined ? raw.note.slice(0, 240) : match.note,
          updatedAt: now,
        })
        .where(and(eq(shoppingBasketItems.id, match.id), eq(shoppingBasketItems.userId, userId)))
        .returning();
      if (updated) saved.push(toBasketItem(updated));
    } else {
      const [inserted] = await db
        .insert(shoppingBasketItems)
        .values({
          id: crypto.randomUUID(),
          userId,
          name: cleanName,
          normalizedName,
          quantity: qty,
          unit,
          estimatedPrice: raw.estimatedPrice ?? null,
          preferredStore: raw.preferredStore?.trim().slice(0, 80) || null,
          checked: false,
          source: raw.source ?? "manual",
          note: (raw.note ?? "").slice(0, 240),
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (inserted) {
        byNorm.set(normalizedName, inserted);
        saved.push(toBasketItem(inserted));
      }
    }
  }
  return saved;
}

export async function updateBasketItem(
  userId: string,
  id: string,
  patch: {
    name?: string;
    quantity?: number;
    unit?: string | null;
    estimatedPrice?: number | null;
    preferredStore?: string | null;
    checked?: boolean;
    note?: string;
  },
  db = getDb(),
): Promise<ShoppingBasketItem> {
  const [existing] = await db
    .select()
    .from(shoppingBasketItems)
    .where(and(eq(shoppingBasketItems.id, id), eq(shoppingBasketItems.userId, userId)))
    .limit(1);
  if (!existing) throw new NotFoundError("Shopping basket item not found.");

  const nextName = patch.name !== undefined ? patch.name.trim().replace(/\s+/g, " ").slice(0, 160) : existing.name;
  const [updated] = await db
    .update(shoppingBasketItems)
    .set({
      name: nextName || existing.name,
      normalizedName: normalizeGroceryName(nextName) || existing.normalizedName,
      quantity: patch.quantity ?? existing.quantity,
      unit: patch.unit !== undefined ? patch.unit?.trim().slice(0, 20) || null : existing.unit,
      estimatedPrice: patch.estimatedPrice !== undefined ? patch.estimatedPrice : existing.estimatedPrice,
      preferredStore: patch.preferredStore !== undefined ? patch.preferredStore?.trim().slice(0, 80) || null : existing.preferredStore,
      checked: patch.checked ?? existing.checked,
      note: patch.note !== undefined ? patch.note.slice(0, 240) : existing.note,
      updatedAt: new Date(),
    })
    .where(and(eq(shoppingBasketItems.id, id), eq(shoppingBasketItems.userId, userId)))
    .returning();
  if (!updated) throw new NotFoundError("Shopping basket item not found.");
  return toBasketItem(updated);
}

export async function deleteBasketItem(userId: string, id: string, db = getDb()): Promise<void> {
  const deleted = await db
    .delete(shoppingBasketItems)
    .where(and(eq(shoppingBasketItems.id, id), eq(shoppingBasketItems.userId, userId)))
    .returning({ id: shoppingBasketItems.id });
  if (deleted.length === 0) throw new NotFoundError("Shopping basket item not found.");
}

export async function clearCheckedBasketItems(userId: string, db = getDb()): Promise<number> {
  const deleted = await db
    .delete(shoppingBasketItems)
    .where(and(eq(shoppingBasketItems.userId, userId), eq(shoppingBasketItems.checked, true)))
    .returning({ id: shoppingBasketItems.id });
  return deleted.length;
}

export async function upsertGroceryAliases(
  userId: string,
  entries: { sourceKey: string; canonicalName: string; category?: string | null }[],
  db = getDb(),
): Promise<GroceryAlias[]> {
  const now = new Date();
  const saved: GroceryAlias[] = [];
  for (const entry of entries) {
    const sourceKey = normalizeGroceryName(entry.sourceKey);
    const canonicalName = entry.canonicalName.trim().replace(/\s+/g, " ").slice(0, 160);
    if (!sourceKey || !canonicalName) continue;
    const category = entry.category?.trim() || null;
    const [row] = await db
      .insert(groceryProductAliases)
      .values({
        id: crypto.randomUUID(),
        userId,
        sourceKey,
        canonicalName,
        category,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [groceryProductAliases.userId, groceryProductAliases.sourceKey],
        set: { canonicalName, category, updatedAt: now },
      })
      .returning();
    if (row) saved.push(toAlias(row));
  }
  return saved;
}

export async function deleteGroceryAlias(userId: string, id: string, db = getDb()): Promise<void> {
  const deleted = await db
    .delete(groceryProductAliases)
    .where(and(eq(groceryProductAliases.id, id), eq(groceryProductAliases.userId, userId)))
    .returning({ id: groceryProductAliases.id });
  if (deleted.length === 0) throw new NotFoundError("Grocery alias not found.");
}
