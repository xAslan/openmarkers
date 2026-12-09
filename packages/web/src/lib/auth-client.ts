import { createAuthClient } from "@nezdemkovski/auth/client";

type AuthResult = {
  data?: unknown;
  error?: {
    message?: string;
  } | null;
};

let modePromise: Promise<boolean> | undefined;
export function usesLocalAuth() {
  return (modePromise ??= fetch("/api/auth/config").then(async (response) => {
    if (!response.ok)
      throw new Error("Could not load authentication configuration");
    return (await response.json()).mode === "local";
  }));
}
export async function localSignIn(email: string, password: string) {
  const response = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Login failed");
  return result;
}

let client: ReturnType<typeof createAuthClient> | undefined;
const getSdk = () => {
  const issuer = import.meta.env.VITE_AUTH_ISSUER;
  const clientId = import.meta.env.VITE_AUTH_CLIENT_ID;
  if (!issuer || !clientId)
    throw new Error(
      "Hosted authentication requires an issuer and client ID at build time.",
    );
  return (client ??= createAuthClient({ issuer, clientId }));
};

let initialization: Promise<
  Awaited<ReturnType<ReturnType<typeof createAuthClient>["initialize"]>>
> | null = null;

const initialize = () => {
  const sdk = getSdk();
  if (!initialization) {
    initialization =
      window.location.pathname === "/auth/callback"
        ? sdk.handleCallback()
        : sdk.initialize();
  }
  return initialization;
};

async function getSession() {
  if (await usesLocalAuth())
    return fetch("/api/auth/session").then((response) =>
      response.json(),
    ) as Promise<{
      data: { session: boolean; user: { email: string } } | null;
      error: null;
    }>;
  const session = await initialize();
  if (!session) {
    return { data: null, error: null };
  }

  return {
    data: {
      session: true,
      user: session.user,
    },
    error: null,
  };
}

export const authClient = {
  getSession,
  signIn: {
    email: async (): Promise<AuthResult> => {
      await getSdk().signIn({ returnTo: "/dashboard" });
      return { data: null, error: null };
    },
  },
  signUp: {
    email: async (): Promise<AuthResult> => {
      await getSdk().signIn({ returnTo: "/dashboard" });
      return { data: null, error: null };
    },
  },
  signOut: async (): Promise<AuthResult> => {
    if (await usesLocalAuth()) {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Logout failed");
    } else await getSdk().signOut();
    initialization = null;
    return { data: { ok: true }, error: null };
  },
  changeEmail: async (_input?: { newEmail: string }): Promise<AuthResult> => {
    throw new Error(
      (await usesLocalAuth())
        ? "Local account changes require updating the private auth configuration and restarting the server."
        : "Email changes are managed by the hosted auth service.",
    );
  },
  changePassword: async (_input?: {
    currentPassword: string;
    newPassword: string;
  }): Promise<AuthResult> => {
    throw new Error(
      (await usesLocalAuth())
        ? "See SELF_HOSTING.md for local password recovery."
        : "Password changes are managed by the hosted auth service.",
    );
  },
};

export async function getAuthToken(): Promise<string | null> {
  if (await usesLocalAuth()) return null;
  await initialize();
  return getSdk().getAccessToken();
}
