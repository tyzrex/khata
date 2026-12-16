import { ok } from "@/server/agent-http";
import { defineAgentRoute } from "@/server/route";
import { studentStatusView } from "@/server/services/agent/student";

export const { GET } = defineAgentRoute()({
  GET: {
    auth: "agent",
    handle: async ({ userId }) => {
      const view = await studentStatusView(userId);
      return ok(view.data, view.message);
    },
  },
});
