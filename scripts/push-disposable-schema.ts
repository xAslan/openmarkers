// Schema push bypasses migration history and must never target a persistent health DB.
if (process.env.ALLOW_SCHEMA_PUSH !== "1") {
  console.error(
    "Schema push is disabled for persistent data. Use bun run db:migrate. For a disposable test database only, explicitly set ALLOW_SCHEMA_PUSH=1.",
  );
  process.exit(1);
}
const child = Bun.spawn(["bunx", "drizzle-kit", "push"], {
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
});
process.exit(await child.exited);
