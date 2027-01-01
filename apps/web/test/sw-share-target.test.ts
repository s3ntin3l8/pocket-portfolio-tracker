import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * `sw.ts` is a service-worker entrypoint (needs `self`/Serwist globals), so its share-target
 * wiring is pinned at the source level alongside `manifest.webmanifest`.
 */
const sw = readFileSync(path.resolve(__dirname, "../src/app/sw.ts"), "utf8");
const manifest = JSON.parse(
  readFileSync(path.resolve(__dirname, "../public/manifest.webmanifest"), "utf8"),
) as {
  share_target?: {
    params?: {
      files?: Array<{ name?: string; accept?: string[] }>;
    };
  };
};

describe("Web Share Target manifest and service worker", () => {
  it("declares image, CSV and PDF accept types in manifest.webmanifest", () => {
    const fileParams = manifest.share_target?.params?.files ?? [];
    expect(fileParams.length).toBeGreaterThan(0);
    const accept = fileParams.flatMap((entry) => entry.accept ?? []);
    expect(accept).toContain("image/png");
    expect(accept).toContain("image/jpeg");
    expect(accept).toContain("image/webp");
    expect(accept).not.toContain("image/*");
    expect(accept).toContain("text/csv");
    expect(accept).toContain(".csv");
    expect(accept).toContain("application/pdf");
  });

  it("reads shared files with getAll and stores x-filename in sw.ts", () => {
    expect(sw).toMatch(/form\.getAll\(/);
    expect(sw).toMatch(/x-filename/);
  });
});
