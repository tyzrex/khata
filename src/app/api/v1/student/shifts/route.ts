import { z } from "zod";
import { idempotencyKeyOf, once } from "@/server/idempotency";
import { ok } from "@/server/agent-http";
import { limits } from "@/server/request-guard";
import { defineAgentRoute } from "@/server/route";
import { logWorkShiftEntry } from "@/server/services/agent/student";

const shiftBodySchema = z.object({
  date: z.string().trim().max(20).optional(),
  employer: z.string().trim().min(1).max(120).optional(),
  hours: z.coerce.number().positive().max(24),
  hourlyRate: z.coerce.number().min(0).max(10_000).optional(),
  dayType: z.enum(["half", "full", "exempt"]).optional(),
  note: z.string().trim().max(240).optional(),
  logToLedger: z.boolean().optional(),
  account: z.string().trim().min(1).max(40).optional(),
  category: z.string().trim().min(1).max(80).optional(),
});

const agentWrite = {
  limiter: limits.agentWrites,
  key: ({ userId }: { userId: string }) => userId,
  message: (retryAfter: number) => `Too many writes. Try again in ${retryAfter} seconds.`,
};

export const { POST } = defineAgentRoute()({
  POST: {
    auth: "agent",
    body: shiftBodySchema,
    limit: agentWrite,
    handle: async ({ userId, body, request }) => {
      const { result: view } = await once(userId, "student-shifts", idempotencyKeyOf(request), body, () => logWorkShiftEntry(userId, body));
      return ok(view.data, view.message, 201);
    },
  },
});
