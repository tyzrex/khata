import { getBookPreferences } from "@/db/book-preferences";
import { getShareBook } from "@/db/shares";
import { buildGroupCsv } from "@/lib/export-shares";
import { NotFoundError } from "@/server/errors";
import { defineRoute } from "@/server/route";

type Context = { id: string };

export const { GET } = defineRoute<Context>()({
  GET: {
    handle: async ({ userId, params }) => {
      const [book, prefs] = await Promise.all([getShareBook(userId), getBookPreferences(userId)]);
      const owned = book.groups.find((group) => group.id === params.id);
      const joined = owned ? null : book.joinedGroups.find((group) => group.id === params.id);
      if (!owned && !joined) throw new NotFoundError("That group was not found.");

      const groupName = (owned ?? joined!).name;
      const expenses = owned ? book.expenses.filter((expense) => expense.groupId === owned.id) : joined!.expenses;
      const settlements = owned ? book.settlements.filter((settlement) => settlement.groupId === owned.id) : joined!.settlements;

      const csv = buildGroupCsv({
        groupName,
        baseCurrency: prefs.currency,
        expenses,
        settlements,
      });
      const slug = groupName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "group";

      return new Response(`\uFEFF${csv}`, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="khata-${slug}.csv"`,
        },
      });
    },
  },
});
