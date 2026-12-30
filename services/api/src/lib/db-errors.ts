/** True for Postgres SQLSTATE 23505 (unique violation), on the error, its cause or its message. */
export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string }; message?: string };
  return (
    e.code === "23505" ||
    e.cause?.code === "23505" ||
    /duplicate key|unique constraint/i.test(e.message ?? "")
  );
}
