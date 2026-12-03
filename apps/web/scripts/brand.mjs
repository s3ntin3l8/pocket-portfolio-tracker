// Shared by generate-icons.mjs and generate-og-image.mjs: the brand mark, the neutral palette
// (DESIGN.md › Colors, dark theme) and the Jost font the OG text is set in.
import { mkdtemp, writeFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** DESIGN.md dark theme. There is no brand accent: the mark is ink on the ground. */
export const PALETTE = {
  ground: "#0b0b0c",
  surface: "#151517",
  raised: "#202023",
  ink: "#f2f2ee",
  muted: "#a9a9a4",
  lineStrong: "rgba(242,242,238,0.45)",
};

// The in-app brand mark (src/components/brand.tsx): lucide-react "Layers". Keep in sync with
// brand.tsx if the glyph ever changes.
export const LAYERS_PATHS = [
  "M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z",
  "M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12",
  "M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17",
];

/**
 * The Layers glyph as a nested <svg>, centred in a `size`x`size` box at `scale` of that box.
 * Default 0.5625 matches the in-app ratio (brand.tsx: 18px glyph / 32px tile).
 */
export function layersGlyph(size, { scale = 0.5625, x = 0, y = 0, stroke = PALETTE.ground } = {}) {
  const glyphSize = Math.round(size * scale);
  const offset = Math.round((size - glyphSize) / 2);
  return (
    `<svg x="${x + offset}" y="${y + offset}" width="${glyphSize}" height="${glyphSize}" viewBox="0 0 24 24" ` +
    `fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
    LAYERS_PATHS.map((d) => `<path d="${d}"/>`).join("") +
    `</svg>`
  );
}

/** The mark: an ink rounded square (radius 15/64, as icon.svg) holding the glyph in ground. */
export function brandTile(size, { x = 0, y = 0, rounded = true } = {}) {
  const rx = rounded ? ` rx="${Math.round((size * 15) / 64)}"` : "";
  return (
    `<rect x="${x}" y="${y}" width="${size}" height="${size}"${rx} fill="${PALETTE.ink}"/>` +
    layersGlyph(size, { x, y })
  );
}

/**
 * Points fontconfig at the committed Jost (scripts/fonts, SIL OFL) so librsvg sets SVG text in
 * it whatever the host has installed. Call before sharp is first imported: fontconfig reads
 * FONTCONFIG_FILE once, when libvips loads. Throws if the font is missing rather than falling
 * back to a generic sans.
 */
export async function loadJost() {
  const fontDir = join(here, "fonts");
  await access(join(fontDir, "Jost-wght.ttf")).catch(() => {
    throw new Error(`Missing ${join(fontDir, "Jost-wght.ttf")}`);
  });
  const dir = await mkdtemp(join(tmpdir(), "pocket-fonts-"));
  const conf = join(dir, "fonts.conf");
  await writeFile(
    conf,
    `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>` +
      `<dir>${fontDir}</dir><cachedir>${join(dir, "cache")}</cachedir></fontconfig>`,
  );
  process.env.FONTCONFIG_FILE = conf;
  return "Jost";
}
