/**
 * The longest edge the chat models read at full detail. A larger picture is scaled down by the
 * provider anyway, so sending more pixels only costs upload size: a phone photo shrinks to a
 * fraction, and ten files fit one message. Not lower: the documents are statements, and a
 * smaller picture is where digits start to be misread.
 */
export const MAX_IMAGE_EDGE = 2576;

/** The size that fits `max` on the longer edge, keeping the aspect ratio; null when it already fits. */
export function fitWithin(
  width: number,
  height: number,
  max = MAX_IMAGE_EDGE,
): { width: number; height: number } | null {
  const longest = Math.max(width, height);
  if (!(longest > max) || !(Math.min(width, height) > 0)) return null;
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** PNG stays PNG (lossless: screenshots of figures); everything else becomes JPEG. */
function outputType(type: string): "image/png" | "image/jpeg" {
  return type === "image/png" ? "image/png" : "image/jpeg";
}

/**
 * Scale an image down to {@link MAX_IMAGE_EDGE} when it is larger. Returns the file unchanged
 * when it already fits, when the browser cannot decode or encode it, or when the result would
 * not be smaller: downscaling is an optimisation, never a reason to lose an attachment.
 */
export async function downscaleImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || typeof createImageBitmap !== "function") return file;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const size = fitWithin(bitmap.width, bitmap.height);
    if (!size) return file;
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const type = outputType(file.type);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
    if (!blob || blob.type !== type || blob.size >= file.size) return file;
    return new File([blob], file.name, { type });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}
