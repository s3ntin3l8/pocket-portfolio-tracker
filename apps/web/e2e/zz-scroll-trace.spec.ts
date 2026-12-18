import { expect, test } from "@playwright/test";

// TEMPORARY measurement (#1651): never merged.
test("trace scroller after arriving on a phone sub-page", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const rows: string[] = [];
  for (let i = 0; i < 25; i++) {
    await page.goto("/en/settings");
    await expect(page.locator("#investing")).toBeHidden();
    await page.evaluate(() => {
      const w = window as unknown as { __t: unknown[] };
      w.__t = [];
      const sc = document.querySelector<HTMLElement>("[data-shell=scroll]")!;
      const t0 = performance.now();
      let last = -1;
      const tick = () => {
        const link = document.querySelector<HTMLElement>("#main a[aria-label='Back to Settings']");
        const top = sc.scrollTop;
        const r = link?.getBoundingClientRect();
        const key = `${top}|${link ? 1 : 0}|${link?.hasAttribute("inert") ? 1 : 0}|${link?.hasAttribute("aria-hidden") ? 1 : 0}`;
        if (key !== (last as unknown)) {
          (w.__t as string[]).push(
            `${Math.round(performance.now() - t0)}ms top=${top} link=${link ? 1 : 0} inert=${link?.hasAttribute("inert")} y=${r ? Math.round(r.top) : "-"} hdr=${document.querySelector("header")?.getBoundingClientRect().height}`,
          );
          last = key as unknown as number;
        }
        if (performance.now() - t0 < 2500) requestAnimationFrame(tick);
      };
      tick();
      sc.addEventListener("scroll", () =>
        (w.__t as string[]).push(`${Math.round(performance.now() - t0)}ms SCROLL ${sc.scrollTop}`),
      );
    });
    await page.getByRole("link", { name: /^Preferences/ }).click();
    await expect(page).toHaveURL(/\/en\/settings\/preferences$/);
    await page.waitForTimeout(2600);
    const t = await page.evaluate(() => (window as unknown as { __t: string[] }).__t);
    rows.push(`#${i}\n  ${t.join("\n  ")}`);
  }
  console.log("TRACE-BEGIN\n" + rows.join("\n") + "\nTRACE-END");
});
