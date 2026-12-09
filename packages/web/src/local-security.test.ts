import { afterAll, describe, expect, test } from "bun:test";

import { createMcpHandler } from "@openmarkers/mcp-server";

import { startWebServer } from "./server";

// Only rejected routes and MCP discovery are exercised: no DB or private files.
const server = startWebServer({
  port: 0,
  publicDir: "/nonexistent-synthetic-frontend",
});
afterAll(() => server.stop(true));
const request = (
  path: string,
  method = "GET",
  body?: unknown,
  origin = "http://localhost:3000",
) =>
  server.fetch(
    new Request(`http://localhost:3000${path}`, {
      method,
      headers: { origin, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );

describe("local server privacy boundaries", () => {
  test("public and cloud routes cannot expose data or invoke hosted services", async () => {
    expect((await request("/api/import", "POST", {})).status).toBe(409);
    expect((await request("/api/public")).status).toBe(404);
    expect((await request("/api/public/synthetic-owner")).status).toBe(404);
    expect(
      (await request("/api/extract", "POST", { file: "synthetic" })).status,
    ).toBe(403);
    expect((await request("/api/billing/checkout", "POST", {})).status).toBe(
      403,
    );
    expect(
      (await request("/.well-known/oauth-protected-resource")).status,
    ).toBe(404);
  });
  test("owner routes reject missing sessions and foreign-origin mutations", async () => {
    const protectedResponse = await request("/api/profiles");
    expect(protectedResponse.status).toBe(401);
    expect(protectedResponse.headers.get("cache-control")).toBe("no-store");
    expect(
      (await request("/api/profiles", "POST", {}, "https://attacker.invalid"))
        .status,
    ).toBe(403);
    expect((await request("/api/import/apply", "POST", {})).status).toBe(401);
    expect(
      (await request("/api/profiles/1", "PATCH", { is_public: true })).status,
    ).toBe(403);
  });
});

test("default MCP discovery contains read tools and excludes every mutation", async () => {
  const handler = createMcpHandler();
  const response = await handler(
    new Request("http://localhost:3000/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      }),
    }),
    "synthetic-owner",
  );
  expect(response.status).toBe(200);
  const text = await response.text();
  const payload = text.startsWith("event:")
    ? JSON.parse(text.split("data: ")[1].trim())
    : JSON.parse(text);
  const names = payload.result.tools.map((tool: { name: string }) => tool.name);
  expect(names).toContain("get_profile");
  expect(names).toContain("get_trends");
  expect(
    names.filter((name: string) =>
      /^(create|update|delete|add|import)_/.test(name),
    ),
  ).toEqual([]);
});
