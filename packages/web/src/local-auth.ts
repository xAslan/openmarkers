import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const digest = (value: string) => createHash("sha256").update(value).digest();
export const isLocalAuth = process.env.AUTH_MODE !== "hosted";
export const LOCAL_USER_ID = "local-owner";
const TTL = 12 * 60 * 60 * 1000;
const COOKIE = "openmarkers_session";

type Owner = { email: string; passwordHash: string };
export function createLocalAuth(options: {
  directory: string;
  email?: string;
  password?: string;
  origin: string;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  const sessions = new Map<string, number>();
  let ownerPromise: Promise<Owner> | undefined;
  let attempts: number[] = [];
  function owner(): Promise<Owner> {
    return (ownerPromise ??= (async () => {
      const path = join(options.directory, "local-auth.json");
      try {
        const data = JSON.parse(await readFile(path, "utf8"));
        if (
          typeof data.email !== "string" ||
          typeof data.passwordHash !== "string"
        )
          throw new Error("Invalid local auth configuration");
        return data as Owner;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      if (options.password && options.password.length < 12)
        throw new Error(
          "LOCAL_AUTH_PASSWORD must contain at least 12 characters",
        );
      await mkdir(options.directory, { recursive: true, mode: 0o700 });
      const password =
        options.password || randomBytes(24).toString("base64url");
      if (!options.password)
        await writeFile(
          join(options.directory, "initial-password.txt"),
          password + "\n",
          { mode: 0o600, flag: "wx" },
        );
      const data = {
        email: options.email || "owner@localhost",
        passwordHash: await Bun.password.hash(password, {
          algorithm: "argon2id",
        }),
      };
      await writeFile(path, JSON.stringify(data), { mode: 0o600, flag: "wx" });
      return data;
    })());
  }
  const cookieToken = (req: Request) =>
    req.headers
      .get("cookie")
      ?.split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1);
  const key = (token: string) => digest(token).toString("hex");
  function safeOrigin(req: Request) {
    return req.headers.get("origin") === options.origin;
  }
  async function verify(req: Request) {
    const token = cookieToken(req);
    if (!token) return null;
    const expires = sessions.get(key(token));
    if (!expires || expires <= now()) {
      sessions.delete(key(token));
      return null;
    }
    return { userId: LOCAL_USER_ID, email: (await owner()).email };
  }
  function response(body: unknown, status = 200, cookie?: string) {
    return Response.json(body, {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(cookie ? { "Set-Cookie": cookie } : {}),
      },
    });
  }
  function cookie(token: string, age: number) {
    return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${options.origin.startsWith("https:") ? "; Secure" : ""}`;
  }
  async function handle(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === "/api/auth/session" && req.method === "GET") {
      const identity = await verify(req);
      return response({
        data: identity
          ? { session: true, user: { email: identity.email } }
          : null,
        error: null,
      });
    }
    if (req.method !== "POST" || !safeOrigin(req))
      return response({ error: "Forbidden" }, 403);
    if (path === "/api/auth/logout") {
      const token = cookieToken(req);
      if (token) sessions.delete(key(token));
      return response({ data: { ok: true }, error: null }, 200, cookie("", 0));
    }
    if (path !== "/api/auth/login")
      return response({ error: "Not found" }, 404);
    attempts = attempts.filter((at) => at > now() - 60_000);
    if (attempts.length >= 10)
      return response(
        { error: "Too many attempts. Try again in a minute." },
        429,
      );
    attempts.push(now());
    let body: { email?: unknown; password?: unknown };
    try {
      body = await req.json();
    } catch {
      return response({ error: "Invalid JSON" }, 400);
    }
    if (
      !body ||
      typeof body.email !== "string" ||
      typeof body.password !== "string" ||
      body.password.length > 1024
    )
      return response({ error: "Invalid credentials" }, 400);
    const account = await owner();
    const validPassword = await Bun.password.verify(
      body.password,
      account.passwordHash,
    );
    if (!validPassword || body.email !== account.email)
      return response({ error: "Invalid email or password" }, 401);
    for (const [token, expiry] of sessions)
      if (expiry <= now()) sessions.delete(token);
    if (sessions.size >= 100) sessions.delete(sessions.keys().next().value!);
    const token = randomBytes(32).toString("hex");
    sessions.set(key(token), now() + TTL);
    return response(
      { data: { ok: true }, error: null },
      200,
      cookie(token, TTL / 1000),
    );
  }
  return { verify, handle, safeOrigin, initialize: owner };
}

export const localAuth = createLocalAuth({
  directory: resolve(
    process.env.HEALTH_DATA_DIR ||
      join(homedir(), "HealthData", "openmarkers", "app"),
  ),
  email: process.env.LOCAL_AUTH_EMAIL,
  password: process.env.LOCAL_AUTH_PASSWORD,
  origin: process.env.APP_ORIGIN || "http://localhost:3000",
});
export function verifyLocalMcp(req: Request) {
  const secret = process.env.LOCAL_MCP_TOKEN;
  const authorization = req.headers.get("authorization");
  if (!secret || secret.length < 32 || !authorization?.startsWith("Bearer "))
    return null;
  return timingSafeEqual(digest(secret), digest(authorization.slice(7)))
    ? {
        userId: LOCAL_USER_ID,
        email: process.env.LOCAL_AUTH_EMAIL || "owner@localhost",
      }
    : null;
}
