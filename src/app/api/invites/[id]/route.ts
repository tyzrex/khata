import { revokeInvite } from "@/db/invites";
import { noContent } from "@/server/http";
import { defineRoute } from "@/server/route";

type Context = { id: string };

export const { DELETE } = defineRoute<Context>()({
  DELETE: {
    handle: async ({ userId, params }) => {
      await revokeInvite(userId, params.id);
      return noContent();
    },
  },
});
