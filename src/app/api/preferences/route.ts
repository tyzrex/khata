import { getBookPreferences, updateBookPreferences } from "@/db/book-preferences";
import { bookPreferencesSchema } from "@/lib/localization";
import { defineRoute } from "@/server/route";

export const { GET, PATCH } = defineRoute()({
  GET: {
    handle: async ({ userId }) => Response.json({ preferences: await getBookPreferences(userId) }),
  },
  PATCH: {
    body: bookPreferencesSchema,
    handle: async ({ userId, body }) => Response.json({ preferences: await updateBookPreferences(userId, body) }),
  },
});
