/**
 * Cells starting with a character a spreadsheet treats as a formula trigger get a leading
 * apostrophe, unless the whole cell is a plain number. Values passed as a JavaScript number
 * are never prefixed.
 */
const NUMBER = /^[+-]?\d+(\.\d+)?([eE][-+]?\d+)?$/;

/**
 * Serialise a header row + data rows to RFC-4180 CSV. Each value is stringified,
 * neutralised against spreadsheet formula injection, and quoted only when it contains
 * a comma, quote, carriage return or newline (quotes doubled).
 */
export function toCsv(headers: string[], rows: (string | number)[][]): string {
  const esc = (v: string | number) => {
    const raw = String(v);
    const safe =
      typeof v !== "number" && /^[=+\-@\t\r]/.test(raw) && !NUMBER.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [headers, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}
