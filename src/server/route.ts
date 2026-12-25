import type { z } from "zod";
import { agentError } from "@/server/agent-http";
import { expireSnapshot } from "@/server/cache-tags";
import { ForbiddenError, RateLimitError, ValidationError, type Audience } from "@/server/errors";
import { canAgent, type AgentIdentity, type AgentScope } from "@/lib/agent-permissions";
import { jsonError } from "@/server/http";
import type { RateLimiter } from "@/server/request-guard";
import { agentIssue, plainIssue } from "@/server/validation";

/**
 * The HTTP edge, declared instead of repeated.
 *
 * Every route used to open with the same four moves — opt out of prerendering,
 * prove who the caller is, validate the body, and turn any throw into a
 * response — and every one of them got a detail wrong somewhere: a route that
 * forgot `beginRequest()`, a validation message phrased for bots shown to a
 * browser, a `ConflictError` that reached the agent API and became a 500.
 *
 * Here those four moves are written once. A route file now says what it needs —
 * who may call it, what shape the input must have, what the budget is — and the
 * combinator guarantees they happen, in that order, every time. A fifth grew out
 * of that: a successful write expires the caller's cached snapshot, so the ledger
 * a route just changed cannot be replayed from cache to the person who changed it.
 */

export type RouteParams = Record<string, string>;

/** Everything a handler is allowed to touch. No direct database, no ambient session. */
export type RequestContext<P extends RouteParams, Q, B> = {
  request: Request;
  /** Resolved dynamic segments, e.g. `{ id }`. */
  params: P;
  url: URL;
  /** The signed-in account. Empty string on a public route. */
  userId: string;
  /** True when `/api/v1` proved identity with an API key rather than a session. */
  viaApiKey: boolean;
  /** Parsed query string. `undefined` unless the route declares `query`. */
  query: Q;
  /** Parsed JSON body. `undefined` unless the route declares `body`. */
  body: B;
};

/** The per-request collaborators, injected so the combinator can be tested without a database. */
export type RouteRuntime = {
  begin(): Promise<void>;
  session(request: Request, sensitive?: boolean): Promise<string>;
  agent(request: Request): Promise<AgentIdentity>;
  body(request: Request, maxBytes?: number): Promise<unknown>;
  optionalBody(request: Request): Promise<unknown>;
  /** Drop the caller's cached snapshot after a write lands. */
  expire(userId: string): void;
};

export type SchemaContext<P extends RouteParams> = Pick<
  RequestContext<P, never, never>,
  "request" | "params" | "url" | "userId" | "viaApiKey"
>;

export type Method<P extends RouteParams, Q, B> = {
  /**
   * How the caller proves who they are.
   * `session` — the browser cookie (the default).
   * `agent` — a personal API key, falling back to a session.
   * `public` — anonymous. The caller still gets past CSRF and rate limits.
   */
  sensitive?: boolean;
  auth?: "session" | "agent" | "public";
  /** Read-only POST endpoints, such as a split preview, opt into the read scope. */
  scope?: AgentScope;
  /**
   * A schema, or a factory for one. The factory form exists because some schemas
   * close over the current date or user preferences on this request.
   */
  query?: z.ZodType<Q> | ((ctx: SchemaContext<P>) => z.ZodType<Q>) | ((ctx: SchemaContext<P>) => Promise<z.ZodType<Q>>);
  body?: z.ZodType<B> | ((ctx: SchemaContext<P>) => z.ZodType<B>) | ((ctx: SchemaContext<P>) => Promise<z.ZodType<B>>);
  /** Treat a missing body as `{}`, so an empty POST can still validate. */
  optionalBody?: boolean;
  /**
   * Read and parse the JSON body without validating its shape. For the endpoints
   * whose payload is validated somewhere closer to the data — an import file
   * reports per-row problems instead of one verdict on the whole file.
   */
  rawBody?: boolean;
  /** Larger capped uploads, used for portable book backups. */
  maxBodyBytes?: number;
  limit?: {
    limiter: RateLimiter;
    /** Usually `userId`, but an anonymous endpoint can key on IP instead. */
    key: (ctx: Pick<RequestContext<RouteParams, unknown, unknown>, "userId" | "viaApiKey" | "request" | "params" | "url">) => string;
    message?: (retryAfter: number) => string;
  };
  /**
   * Set `false` on a write that cannot change the snapshot a signed-in screen is
   * rendered from — revoking a session, renaming an API key, editing push
   * preferences. Those endpoints still go through every other guarantee here; this
   * only says their write is not worth throwing a cached ledger away for.
   */
  snapshot?: boolean;
  handle: (ctx: RequestContext<P, Q, B>) => Response | Promise<Response>;
};

type RawHandler = {
  (request: Request): Promise<Response>;
  (request: Request, context: { params: Promise<RouteParams> }): Promise<Response>;
};

export type RouteHandlers = {
  GET?: RawHandler;
  POST?: RawHandler;
  PATCH?: RawHandler;
  DELETE?: RawHandler;
};

const VERBS = ["GET", "POST", "PATCH", "DELETE"] as const;

/** A route may declare its schema directly, or build one per request. */
function resolve<S>(schema: S | ((ctx: never) => S | Promise<S>), ctx: unknown): S | Promise<S> {
  return typeof schema === "function" ? (schema as (ctx: unknown) => S | Promise<S>)(ctx) : schema;
}

/**
 * Loaded on demand rather than imported at module scope: `defineRoute` is pure
 * enough to unit test, and a test should not have to boot Better Auth and the
 * pg pool to exercise it.
 */
let defaultRuntime: Promise<RouteRuntime> | null = null;

function loadDefaultRuntime(): Promise<RouteRuntime> {
  defaultRuntime ??= (async () => {
    const [{ beginRequest, readJson, readOptionalJson }, { requireUserId, requireAgentIdentity }] = await Promise.all([import("@/server/http"), import("@/server/session")]);
    return {
      begin: beginRequest,
      session: requireUserId,
      agent: requireAgentIdentity,
      body: readJson,
      optionalBody: readOptionalJson,
      expire: expireSnapshot,
    };
  })();
  return defaultRuntime;
}

const MUTATING = new Set(["POST", "PATCH", "DELETE"]);

function build<P extends RouteParams, Q, B>(verb: string, method: Method<P, Q, B>, audience: Audience, runtime?: RouteRuntime): RawHandler {
  const auth = method.auth ?? "session";
  const expiresSnapshot = MUTATING.has(verb) && method.snapshot !== false;
  return async function handler(request: Request, context?: { params?: Promise<RouteParams> }) {
    let writer: AgentIdentity | undefined;
    let finish: ((response: Response) => Promise<void>) | undefined;
    const rt = runtime ?? (await loadDefaultRuntime());
    try {
      // First, always: this is what marks the route as dynamic. Before it, a
      // handler could be prerendered into a shell with no identity in it.
      await rt.begin();

      const url = new URL(request.url);
      const params = (context?.params ? await context.params : {}) as P;

      let userId = "";
      let viaApiKey = false;
      if (auth === "session") {
        userId = await rt.session(request, method.sensitive);
      } else if (auth === "agent") {
        const identity = await rt.agent(request);
        userId = identity.userId;
        viaApiKey = identity.viaApiKey;
        if (viaApiKey && identity.apiKeyId && MUTATING.has(verb)) writer = identity;
        const scope = method.scope ?? (verb === "GET" ? "read" : verb === "DELETE" ? "delete" : "write");
        if (!canAgent(identity, scope)) throw new ForbiddenError(`This agent key does not have ${scope} access.`);
      }

      let query = undefined as Q;
      if (method.query) {
        const schema = await resolve(method.query, { request, params, url, userId, viaApiKey });
        const parsed = schema.safeParse(Object.fromEntries(url.searchParams));
        if (!parsed.success) throw new ValidationError(audience === "agent" ? agentIssue(parsed.error) : plainIssue(parsed.error));
        query = parsed.data;
      }

      // Spend the budget before reading anything: a caller over their limit should
      // not get a megabyte buffered and parsed on the way to being refused.
      if (method.limit) {
        const key = method.limit.key({ request, params, url, userId, viaApiKey });
        const taken = await method.limit.limiter.take(key);
        if (!taken.ok) {
          throw new RateLimitError(method.limit.message?.(taken.retryAfter) ?? `Too many attempts. Try again in ${taken.retryAfter} seconds.`, taken.retryAfter);
        }
      }

      let body = undefined as B;
      if (method.rawBody) {
        body = (method.optionalBody ? await rt.optionalBody(request) : await rt.body(request, method.maxBodyBytes)) as B;
      } else if (method.body) {
        const raw = method.optionalBody ? await rt.optionalBody(request) : await rt.body(request, method.maxBodyBytes);
        const schema = await resolve(method.body, { request, params, url, userId, viaApiKey });
        const parsed = schema.safeParse(raw);
        if (!parsed.success) throw new ValidationError(audience === "agent" ? agentIssue(parsed.error) : plainIssue(parsed.error));
        body = parsed.data;
      }

      if (writer?.apiKeyId) {
        const { limits } = await import("@/server/request-guard");
        const budget = await limits.agentKeyWrites.take(writer.apiKeyId);
        if (!budget.ok) throw new RateLimitError("Agent write limit reached.", budget.retryAfter);
        const { beginAgentOperation, finishAgentOperation } = await import("@/db/agent-operations");
        const resource = url.pathname.split("/")[3] ?? "unknown";
        const id = await beginAgentOperation(writer, `REST ${verb} ${resource}`);
        finish = async (result) => {
          // A logging failure must never prompt a client to repeat a committed payment.
          await finishAgentOperation(id, result.ok ? { status: "succeeded" } : { status: "failed", errorStatus: result.status })
            .catch(() => console.error("Could not finalize agent operation", id));
        };
      }
      const response = await method.handle({ request, params, url, userId, viaApiKey, query, body });

      // Only a write that actually landed may expire anything: a rejected body
      // left the rows exactly as they were, and expiring on the strength of an
      // attempt would throw away a good cache entry for nothing.
      if (expiresSnapshot && response.status < 400 && userId) rt.expire(userId);

      await finish?.(response);
      return response;
    } catch (error) {
      const response = audience === "agent" ? agentError(error) : jsonError(error);
      await finish?.(response);
      return response;
    }
  };
}

export type RouteOptions = {
  /** Only the tests pass this. */
  runtime?: RouteRuntime;
};

/**
 * Fixed when the caller says so (`Q`, `B` default to `never` = "infer from the
 * schemas"), which is what lets one route hold two verbs with different bodies.
 */
type Definition<P extends RouteParams, Q = never, B = never> = <
  QGet = unknown, BGet = unknown,
  QPost = unknown, BPost = unknown,
  QPatch = unknown, BPatch = unknown,
  QDelete = unknown, BDelete = unknown,
>(
  methods: {
    GET?: Method<P, [Q] extends [never] ? QGet : Q, [B] extends [never] ? BGet : B>;
    POST?: Method<P, [Q] extends [never] ? QPost : Q, [B] extends [never] ? BPost : B>;
    PATCH?: Method<P, [Q] extends [never] ? QPatch : Q, [B] extends [never] ? BPatch : B>;
    DELETE?: Method<P, [Q] extends [never] ? QDelete : Q, [B] extends [never] ? BDelete : B>;
  },
  options?: RouteOptions,
) => RouteHandlers;

function definitionFor(audience: Audience): Definition<RouteParams> {
  return (methods, options) => {
    const handlers: RouteHandlers = {};
    for (const verb of VERBS) {
      const method = methods[verb];
      if (method) handlers[verb] = build(verb, method as Method<RouteParams, unknown, unknown>, audience, options?.runtime);
    }
    return handlers;
  };
}

/**
 * A route on the browser API: errors come back as `{ error }`.
 *
 * Curried so `Q` and `B` stay inferred from the schemas while a route with
 * dynamic segments can still name its params: `defineRoute<{ id: string }>()(…)`.
 */
export function defineRoute<P extends RouteParams = RouteParams, Q = never, B = never>(): Definition<P, Q, B> {
  return definitionFor("app") as unknown as Definition<P, Q, B>;
}

/** A route on the agent API: every answer is `{ ok, message | error, data }`. */
export function defineAgentRoute<P extends RouteParams = RouteParams, Q = never, B = never>(): Definition<P, Q, B> {
  return definitionFor("agent") as unknown as Definition<P, Q, B>;
}
