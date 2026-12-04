/** A country code's name in `locale` ("DE" → "Germany"), or the code itself when the runtime
 *  cannot name it. */
export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
