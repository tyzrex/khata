import { z } from "zod";
import {
  addBasketItems,
  clearCheckedBasketItems,
  deleteBasketItem,
  deleteGroceryAlias,
  deletePantryItem,
  getGroceryWorkspace,
  updateBasketItem,
  updatePantryItem,
  upsertGroceryAliases,
  upsertPantryItems,
} from "@/db/groceries";
import { GROCERY_CATEGORIES, PANTRY_STATUSES } from "@/lib/grocery";
import { defineRoute } from "@/server/route";

const pantryInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  quantity: z.number().finite().positive().max(10_000).optional(),
  unit: z.string().trim().max(20).nullable().optional(),
  status: z.enum(PANTRY_STATUSES).optional(),
  category: z.enum(GROCERY_CATEGORIES).optional(),
  source: z.enum(["manual", "receipt", "ai"]).optional(),
});

const basketInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  quantity: z.number().finite().positive().max(10_000).optional(),
  unit: z.string().trim().max(20).nullable().optional(),
  estimatedPrice: z.number().finite().nonnegative().max(10_000_000).nullable().optional(),
  preferredStore: z.string().trim().max(80).nullable().optional(),
  source: z.enum(["manual", "pantry", "ai"]).optional(),
  note: z.string().max(240).optional(),
});

const groceryWorkspaceActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("upsertPantry"), items: z.array(pantryInputSchema).min(1).max(80) }),
  z.object({
    action: z.literal("updatePantry"),
    id: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(160).optional(),
    quantity: z.number().finite().positive().max(10_000).optional(),
    unit: z.string().trim().max(20).nullable().optional(),
    status: z.enum(PANTRY_STATUSES).optional(),
    category: z.enum(GROCERY_CATEGORIES).optional(),
  }),
  z.object({ action: z.literal("deletePantry"), id: z.string().trim().min(1).max(100) }),
  z.object({ action: z.literal("addBasket"), items: z.array(basketInputSchema).min(1).max(80) }),
  z.object({
    action: z.literal("updateBasket"),
    id: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(160).optional(),
    quantity: z.number().finite().positive().max(10_000).optional(),
    unit: z.string().trim().max(20).nullable().optional(),
    estimatedPrice: z.number().finite().nonnegative().max(10_000_000).nullable().optional(),
    preferredStore: z.string().trim().max(80).nullable().optional(),
    checked: z.boolean().optional(),
    note: z.string().max(240).optional(),
  }),
  z.object({ action: z.literal("deleteBasket"), id: z.string().trim().min(1).max(100) }),
  z.object({ action: z.literal("clearCheckedBasket") }),
  z.object({
    action: z.literal("upsertAliases"),
    entries: z
      .array(
        z.object({
          sourceKey: z.string().trim().min(1).max(160),
          canonicalName: z.string().trim().min(1).max(160),
          category: z.enum(GROCERY_CATEGORIES).nullable().optional(),
        }),
      )
      .min(1)
      .max(50),
  }),
  z.object({ action: z.literal("deleteAlias"), id: z.string().trim().min(1).max(100) }),
]);

export const { GET, POST } = defineRoute()({
  GET: {
    snapshot: false,
    handle: async ({ userId }) => Response.json(await getGroceryWorkspace(userId)),
  },
  POST: {
    body: groceryWorkspaceActionSchema,
    snapshot: false,
    handle: async ({ userId, body }) => {
      switch (body.action) {
        case "upsertPantry":
          await upsertPantryItems(userId, body.items);
          break;
        case "updatePantry":
          await updatePantryItem(userId, body.id, body);
          break;
        case "deletePantry":
          await deletePantryItem(userId, body.id);
          break;
        case "addBasket":
          await addBasketItems(userId, body.items);
          break;
        case "updateBasket":
          await updateBasketItem(userId, body.id, body);
          break;
        case "deleteBasket":
          await deleteBasketItem(userId, body.id);
          break;
        case "clearCheckedBasket":
          await clearCheckedBasketItems(userId);
          break;
        case "upsertAliases":
          await upsertGroceryAliases(userId, body.entries);
          break;
        case "deleteAlias":
          await deleteGroceryAlias(userId, body.id);
          break;
      }
      return Response.json(await getGroceryWorkspace(userId));
    },
  },
});
