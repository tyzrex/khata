import { idempotencyKeyOf } from "@/server/idempotency";
import { z } from "zod";
import { accountNameSchema, moneySchema } from "@/lib/schemas";
import { ok } from "@/server/agent-http";
import { limits } from "@/server/request-guard";
import { defineAgentRoute } from "@/server/route";
import { refundEntry } from "@/server/services/agent/student";

type Context = { id: string };

const bodySchema = z.object({
  amount: moneySchema.optional(),
  date: z.string().trim().max(20).optional(),
  account: accountNameSchema.optional(),
  note: z.string().trim().max(500).optional(),
});

const agentWrite = {
  limiter: limits.agentWrites,
  key: ({ userId }: { userId: string }) => userId,
  message: (retryAfter: number) => `Too many writes. Try again in ${retryAfter} seconds.`,
};

export const { POST } = defineAgentRoute<Context>()({
  POST: {
    auth: "agent",
    body: bodySchema,
    optionalBody: true,
    limit: agentWrite,
    handle: async ({ request, userId, params, body }) => {
      const view = await refundEntry(userId, params.id, { ...body, requestId: idempotencyKeyOf(request) ?? undefined });
      return ok(view.data, view.message, 201);
    },
  },
});
