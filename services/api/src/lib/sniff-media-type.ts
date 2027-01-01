/**
 * What a file's own leading bytes say it is, or null. Claimed media types are never trusted.
 * Kept in one place so upload routes and chat attachments agree on what is accepted.
 */
export type SniffedMediaType = "image/png" | "image/jpeg" | "image/webp" | "application/pdf";

export function sniffMediaType(buf: Uint8Array): SniffedMediaType | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => buf[i + k] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  return null;
}
