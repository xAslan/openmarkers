import { Activity, LockKeyhole, Moon } from "lucide-react";
import { useState } from "react";

import { localSignIn } from "../lib/auth-client";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export default function LocalAuthPage({
  onAuthenticated,
  onToggleTheme,
  isAuthenticated,
}: {
  onAuthenticated: () => void;
  onToggleTheme: () => void;
  isAuthenticated: boolean;
}) {
  const [email, setEmail] = useState("owner@localhost");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="min-h-dvh bg-background text-foreground flex items-center justify-center px-6">
      <Button
        variant="ghost"
        className="absolute top-5 right-5"
        onClick={onToggleTheme}
        aria-label="Toggle theme"
      >
        <Moon className="size-4" />
      </Button>
      <section className="w-full max-w-sm space-y-7">
        <div className="space-y-3">
          <Activity className="size-9 text-emerald-500" />
          <p className="text-xs tracking-widest uppercase text-muted-foreground">
            OpenMarkers · Personal health
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">
            Your health, over time.
          </h1>
          <p className="text-sm text-muted-foreground">
            Explore your lab results in your private, locally hosted dashboard.
          </p>
        </div>
        {isAuthenticated ? (
          <Button className="w-full" onClick={onAuthenticated}>
            Open dashboard
          </Button>
        ) : (
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              setBusy(true);
              setError("");
              try {
                await localSignIn(email, password);
                setPassword("");
                onAuthenticated();
              } catch (error) {
                setError(
                  error instanceof Error ? error.message : "Login failed",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="local-email">Email</Label>
              <Input
                id="local-email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="local-password">Password</Label>
              <Input
                id="local-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button className="w-full" type="submit" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </Button>
          </form>
        )}
        <div className="border-t pt-5 text-xs text-muted-foreground space-y-2">
          <p className="flex items-center gap-2">
            <LockKeyhole className="size-3" /> Local account. No external
            identity provider.
          </p>
          <p>
            For first login, use the password in your HealthData directory’s
            initial-password.txt, or the password configured during setup.
          </p>
        </div>
      </section>
    </main>
  );
}
