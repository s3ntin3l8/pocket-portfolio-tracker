import { expect, test, type Locator } from "@playwright/test";

/**
 * The on/off switch on a phone: jsdom has no layout, no coarse pointer and no forced colours, so
 * its box and what it draws are measured here, on switches that sit outside `ToggleRow` (#1503).
 */

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

/** The element's box, what a tap 21px from its centre reaches, and what it draws. */
async function measure(control: Locator) {
  return control.evaluate((el) => {
    el.scrollIntoView({ block: "center" });
    const box = el.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const reaches = (dx: number, dy: number) =>
      el.contains(document.elementFromPoint(cx + dx, cy + dy));
    const track = el.querySelector('[data-slot="switch-track"]')!.getBoundingClientRect();
    const thumb = el.querySelector('[data-slot="switch-thumb"]')!.getBoundingClientRect();
    return {
      coarse: window.matchMedia("(pointer: coarse)").matches,
      width: box.width,
      height: box.height,
      hit: [reaches(-21, 0), reaches(21, 0), reaches(0, -21), reaches(0, 21)],
      // What the button takes up in its row: its box plus its (negative) margins.
      footprint: {
        width:
          box.width +
          parseFloat(getComputedStyle(el).marginLeft) +
          parseFloat(getComputedStyle(el).marginRight),
        height:
          box.height +
          parseFloat(getComputedStyle(el).marginTop) +
          parseFloat(getComputedStyle(el).marginBottom),
      },
      track: { width: track.width, height: track.height },
      // How far the thumb sits inside the track: 2px at either end.
      thumb: { x: thumb.left - track.left, y: thumb.top - track.top },
    };
  });
}

const SWITCHES = [
  { path: "/en/settings/preferences", name: "Keyboard shortcuts" },
  { path: "/en/savings", name: "Show projection" },
];

for (const { path, name } of SWITCHES) {
  test(`"${name}" is a 44px target on touch and draws a 36 by 20 track`, async ({ page }) => {
    await page.goto(path);
    const control = page.getByRole("switch", { name });
    await expect(control).toBeVisible();
    const box = await measure(control);
    expect(box.coarse).toBe(true);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.hit).toEqual([true, true, true, true]);
    expect(box.footprint).toEqual({ width: 36, height: 20 });
    expect(box.track).toEqual({ width: 36, height: 20 });

    for (let i = 0; i < 2; i++) {
      const checked = await control.isChecked();
      await expect
        .poll(async () => (await measure(control)).thumb)
        .toEqual({ x: checked ? 18 : 2, y: 2 });
      await control.click();
      await expect(control).toBeChecked({ checked: !checked });
    }
  });
}

test("track and thumb stay visible in forced colours", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/en/settings/preferences");
  const control = page.getByRole("switch", { name: "Keyboard shortcuts" });
  await expect(control).toBeVisible();
  const drawn = () =>
    control.evaluate((el) => {
      const style = (slot: string) => getComputedStyle(el.querySelector(`[data-slot="${slot}"]`)!);
      return {
        page: getComputedStyle(document.body).backgroundColor,
        track: style("switch-track").backgroundColor,
        edge: style("switch-track").borderTopColor,
        thumb: style("switch-thumb").backgroundColor,
      };
    });

  for (let i = 0; i < 2; i++) {
    const checked = await control.isChecked();
    await expect(async () => {
      const colours = await drawn();
      // The track has an outline either way, and the thumb stands out from what is under it.
      expect(colours.edge).not.toBe(colours.page);
      expect(colours.thumb).not.toBe(checked ? colours.track : colours.page);
    }).toPass();
    await control.screenshot({ path: `test-results/switch-forced-${checked ? "on" : "off"}.png` });
    await control.click();
    await expect(control).toBeChecked({ checked: !checked });
  }
});
