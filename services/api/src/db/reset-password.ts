import { initDb, closeDb } from "./client.js";
import { resetLocalPassword } from "../services/local-password-reset.js";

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

  // initDb() would otherwise fall back to an empty in-memory database.
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");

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
