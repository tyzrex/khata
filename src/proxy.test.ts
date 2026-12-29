import { expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

test("public split pages and lookups do not require a session, while management does", () => {
  const request = (path: string) => new NextRequest(`http://localhost:3847${path}`);
  expect(proxy(request("/split/abc")).headers.get("x-middleware-next")).toBe("1");
  expect(proxy(request("/api/public-splits/abc")).headers.get("x-middleware-next")).toBe("1");
  expect(proxy(request("/api/quick-splits")).status).toBe(401);
  expect(proxy(request("/quick-split")).status).toBe(307);
});
