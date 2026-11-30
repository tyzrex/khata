import { getBookPreferences } from "@/db/book-preferences";
import { defineAgentRoute } from "@/server/route";
import { ok } from "@/server/agent-http";
import { expenseInput } from "@/server/agent/schemas";
import { previewExpense } from "@/server/services/agent/expenses";
import { todayInTimezone } from "@/lib/period";

export const { POST } = defineAgentRoute()({
  POST: { auth: "agent", scope: "read", snapshot: false, body: async ({ userId }) => expenseInput(todayInTimezone((await getBookPreferences(userId)).timezone)), handle: async ({ userId, body }) => {
    const view = await previewExpense(userId, body);
    return ok(view.data, view.message);
  } },
});
