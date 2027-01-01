/**
 * Reset a local account's password from the command line, for when no admin can sign in.
 * Prints the temporary password once to stdout (never through the logger). Run via the
 * `auth:reset-password` script, or `node services/api/dist/db/reset-password.js` in the
 * production image. It does not apply migrations: the API does that at startup.
 */
const USAGE = "Usage: reset-password <email> [--allow-local-fallback]";

async function main(args: string[]): Promise<void> {
  const allowLocalFallback = args.includes("--allow-local-fallback");
  const rest = args.filter((a) => a !== "--allow-local-fallback");
  if (rest.length !== 1 || rest[0].startsWith("-")) throw new Error(USAGE);
  const [email] = rest;

  // With no AUTH_LOCAL_SECRET the API registers /auth/local/login as a 503 stub, so a
  // password set here could never sign in (and would still revoke the account's tokens).
  if (!process.env.AUTH_LOCAL_SECRET?.trim() && !process.env.AUTH_LOCAL_SECRET_FILE?.trim()) {
    throw new Error(
      "AUTH_LOCAL_SECRET is not set — local password sign-in is disabled, so the new " +
        "password could never sign in. Set AUTH_LOCAL_SECRET (or AUTH_LOCAL_SECRET_FILE) first.",
    );
  }

  // initDb() would otherwise fall back to an empty in-memory database.
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");

  // Load the DB modules only after the env guards, so a misconfigured invocation fails fast
  // and the guard can be tested without built workspace packages.
  const { initDb, closeDb } = await import("./client.js");
  const { resetLocalPassword } = await import("../services/local-password-reset.js");
  const db = await initDb(url);
  try {
    const result = await resetLocalPassword(db, email, { allowLocalFallback });
    if (result.status === "not_found") {
      throw new Error(`Not found: no user with e-mail ${email}`);
    }
    if (result.status === "refused") {
      throw new Error(
        "Refused: this account signs in through OIDC and has no local password. " +
          "Pass --allow-local-fallback to create a local login for it.",
      );
    }
    console.log(`Temporary password: ${result.tempPassword}`);
  } finally {
    await closeDb();
  }
}

main(process.argv.slice(2)).catch((err: Error) => {
  // A Drizzle error message carries the query parameters (the password hash); print its cause.
  console.error(err.cause instanceof Error ? err.cause.message : err.message);
  process.exit(1);
});
