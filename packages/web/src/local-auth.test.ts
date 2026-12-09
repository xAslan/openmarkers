import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createLocalAuth, LOCAL_USER_ID, verifyLocalMcp } from "./local-auth";

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});
async function fixture(
  password: string | undefined = "synthetic-test-password",
) {
  const directory = await mkdtemp(join(tmpdir(), "openmarkers-auth-test-"));
  directories.push(directory);
  let now = 1000;
  const auth = createLocalAuth({
    directory,
    password,
    origin: "http://localhost:3000",
    now: () => now,
  });
  return {
    auth,
    directory,
    advance: () => {
      now += 13 * 60 * 60 * 1000;
    },
  };
}
function login(
  password = "synthetic-test-password",
  origin = "http://localhost:3000",
) {
  return new Request("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email: "owner@localhost", password }),
  });
}
describe("private local owner authentication", () => {
  test("valid login creates an HttpOnly session that expires and is revocable", async () => {
    const { auth, advance } = await fixture();
    const response = await auth.handle(login());
    expect(response.status).toBe(200);
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    const request = new Request("http://localhost:3000/api/profiles", {
      headers: { cookie },
    });
    expect((await auth.verify(request))?.userId).toBe(LOCAL_USER_ID);
    const logout = new Request("http://localhost:3000/api/auth/logout", {
      method: "POST",
      headers: { cookie, origin: "http://localhost:3000" },
    });
    expect((await auth.handle(logout)).status).toBe(200);
    expect(await auth.verify(request)).toBeNull();
    const second = await auth.handle(login());
    advance();
    expect(
      await auth.verify(
        new Request(request.url, {
          headers: { cookie: second.headers.get("set-cookie")! },
        }),
      ),
    ).toBeNull();
  });
  test("foreign origins and wrong passwords cannot sign in", async () => {
    const { auth } = await fixture();
    expect(
      (
        await auth.handle(
          login("synthetic-test-password", "https://attacker.invalid"),
        )
      ).status,
    ).toBe(403);
    expect((await auth.handle(login("incorrect-password"))).status).toBe(401);
    expect(
      await auth.verify(new Request("http://localhost:3000/api/profiles")),
    ).toBeNull();
  });
  test("passwords are hashed and owner configuration persists across restarts", async () => {
    const { auth, directory } = await fixture();
    await auth.initialize();
    const raw = await readFile(join(directory, "local-auth.json"), "utf8");
    expect(raw).not.toContain("synthetic-test-password");
    expect((await stat(join(directory, "local-auth.json"))).mode & 0o777).toBe(
      0o600,
    );
    const restarted = createLocalAuth({
      directory,
      origin: "http://localhost:3000",
    });
    expect((await restarted.handle(login())).status).toBe(200);
  });
  test("zero-configuration startup saves a private random initial password", async () => {
    const { directory } = await fixture();
    const auth = createLocalAuth({
      directory,
      origin: "http://localhost:3000",
    });
    await auth.initialize();
    const password = (
      await readFile(join(directory, "initial-password.txt"), "utf8")
    ).trim();
    expect(password.length).toBeGreaterThanOrEqual(32);
    expect(
      (await stat(join(directory, "initial-password.txt"))).mode & 0o777,
    ).toBe(0o600);
    expect((await auth.handle(login(password))).status).toBe(200);
  });
  test("repeated login attempts are bounded", async () => {
    const { auth } = await fixture();
    for (let i = 0; i < 10; i++) await auth.handle(login("wrong"));
    expect((await auth.handle(login())).status).toBe(429);
  });
});

test("MCP requires an explicitly configured strong bearer token, never a browser cookie", () => {
  const previous = process.env.LOCAL_MCP_TOKEN;
  try {
    delete process.env.LOCAL_MCP_TOKEN;
    expect(verifyLocalMcp(new Request("http://localhost:3000/mcp"))).toBeNull();
    process.env.LOCAL_MCP_TOKEN = "synthetic-token-with-at-least-32-characters";
    expect(
      verifyLocalMcp(
        new Request("http://localhost:3000/mcp", {
          headers: { cookie: "openmarkers_session=anything" },
        }),
      ),
    ).toBeNull();
    expect(
      verifyLocalMcp(
        new Request("http://localhost:3000/mcp", {
          headers: { authorization: "Bearer wrong" },
        }),
      ),
    ).toBeNull();
    expect(
      verifyLocalMcp(
        new Request("http://localhost:3000/mcp", {
          headers: { authorization: `Bearer ${process.env.LOCAL_MCP_TOKEN}` },
        }),
      )?.userId,
    ).toBe(LOCAL_USER_ID);
  } finally {
    if (previous === undefined) delete process.env.LOCAL_MCP_TOKEN;
    else process.env.LOCAL_MCP_TOKEN = previous;
  }
});
