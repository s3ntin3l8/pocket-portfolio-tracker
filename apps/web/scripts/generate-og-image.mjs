// Renders the 1200x630 social-preview card (Open Graph / Twitter) into public/og-image.jpg.
// Run manually after changing the brand; the output is committed so production builds need no
// image tooling. Usage:
//   npm run generate-og-image --workspace @portfolio/web
// Text is set in the committed Jost (scripts/fonts) through a private fontconfig, so the result
// does not depend on the fonts installed on the host.
//
// DESIGN.md: a flat neutral ground, ink type, no brand accent. The one coloured element is a
// small holdings map, the app's signature view, in its gain/loss shades (the only job colour
// has besides the depot code). It is drawn here rather than cut from an app screenshot so the
// card does not go stale with the UI.
import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PALETTE, brandTile, loadJost } from "./brand.mjs";

const FONT = await loadJost();
// fontconfig reads FONTCONFIG_FILE when libvips loads, so sharp is imported after loadJost().
const { default: sharp } = await import("sharp");

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const W = 1200;
const H = 630;

// DESIGN.md heat shades, dark theme.
const HEAT = {
  g1: "#17301f",
  g2: "#1b4a2c",
  g3: "#23743f",
  g4: "#2fa557",
  g5: "#3bd16f",
  l1: "#3a1b16",
  l2: "#64251b",
  l3: "#a63325",
  cash: "#2a2a2f",
};

// The map box: a surface box (radius 1.15rem ≈ 18px) holding a nested treemap, laid out by
// hand as fractions of the inner area: [x, y, w, h, shade].
const BOX = { x: 700, y: 120, w: 420, h: 390, r: 18, pad: 18, gap: 6 };
const CELLS = [
  [0, 0, 0.56, 0.42, "g4"],
  [0.56, 0, 0.44, 0.24, "g2"],
  [0.56, 0.24, 0.24, 0.18, "l1"],
  [0.8, 0.24, 0.2, 0.18, "g1"],
  [0, 0.42, 0.34, 0.32, "g3"],
  [0.34, 0.42, 0.22, 0.32, "l2"],
  [0.56, 0.42, 0.44, 0.32, "g5"],
  [0, 0.74, 0.24, 0.26, "cash"],
  [0.24, 0.74, 0.2, 0.26, "g2"],
  [0.44, 0.74, 0.18, 0.26, "l3"],
  [0.62, 0.74, 0.38, 0.26, "g1"],
];
const inner = {
  x: BOX.x + BOX.pad,
  y: BOX.y + BOX.pad,
  w: BOX.w - 2 * BOX.pad,
  h: BOX.h - 2 * BOX.pad,
};
const g = BOX.gap / 2;
const mapSvg =
  `<rect x="${BOX.x}" y="${BOX.y}" width="${BOX.w}" height="${BOX.h}" rx="${BOX.r}" fill="${PALETTE.surface}"/>` +
  CELLS.map(([fx, fy, fw, fh, shade]) => {
    const x = inner.x + fx * inner.w + (fx > 0 ? g : 0);
    const y = inner.y + fy * inner.h + (fy > 0 ? g : 0);
    const w = fw * inner.w - (fx > 0 ? g : 0) - (fx + fw < 0.999 ? g : 0);
    const h = fh * inner.h - (fy > 0 ? g : 0) - (fy + fh < 0.999 ? g : 0);
    // Map tiles: radius 0.4rem ≈ 6px.
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="6" fill="${HEAT[shade]}"/>`;
  }).join("");

// Asset-class pills: outline buttons (inset 1px line-strong), uppercase letter-spaced labels.
const chips = ["Stocks", "Funds", "Gold", "Bonds", "Cash"];
let chipX = 80;
const chipSvg = chips
  .map((label) => {
    const w = label.length * 13 + 44;
    const out =
      `<rect x="${chipX + 0.5}" y="440.5" width="${w - 1}" height="43" rx="21.5" fill="none" stroke="${PALETTE.lineStrong}"/>` +
      `<text x="${chipX + w / 2}" y="468" font-family="${FONT}" font-size="15" font-weight="600" letter-spacing="1.2" fill="${PALETTE.ink}" text-anchor="middle">${label.toUpperCase()}</text>`;
    chipX += w + 10;
    return out;
  })
  .join("");

const svg = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
    `<rect width="${W}" height="${H}" fill="${PALETTE.ground}"/>` +
    brandTile(64, { x: 80, y: 80 }) +
    `<text x="164" y="125" font-family="${FONT}" font-size="40" font-weight="500" fill="${PALETTE.ink}">Pocket</text>` +
    `<text x="80" y="274" font-family="${FONT}" font-size="60" font-weight="300" letter-spacing="-1.2" fill="${PALETTE.ink}">Every asset,</text>` +
    `<text x="80" y="344" font-family="${FONT}" font-size="60" font-weight="300" letter-spacing="-1.2" fill="${PALETTE.ink}">one clear number.</text>` +
    `<text x="80" y="398" font-family="${FONT}" font-size="24" font-weight="400" fill="${PALETTE.muted}">Every brokerage in a single figure.</text>` +
    chipSvg +
    mapSvg +
    `</svg>`,
);

const out = join(publicDir, "og-image.jpg");
await sharp(svg).jpeg({ quality: 85, mozjpeg: true }).toFile(out);

console.log(
  `Generated ${W}x${H} social card → public/og-image.jpg (${(await stat(out)).size} bytes)`,
);
