import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import {
  PINNED_CHANGE_EVENT,
  SettingsColumns,
  SettingsFrame,
  SettingsSection,
  scrollParent,
} from "../src/components/settings-frame/settings-frame";
import { JumpPills } from "../src/components/settings-frame/jump-pills";
import { MenuTile, SettingsMenu } from "../src/components/settings-frame/settings-menu";
import { BentoBox } from "../src/components/holdings/bento-box";

const ITEMS = [
  { id: "investing", label: "Investing" },
  { id: "preferences", label: "Preferences" },
  { id: "maintenance", label: "Maintenance" },
];

/** Section tops in viewport coordinates, as the spy reads them. Mutated by tests. */
let tops: Record<string, number> = {};
let pillRowBottom = 120;
let scrollMetrics = { scrollTop: 0, clientHeight: 800, scrollHeight: 3000 };

function stubLayout() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const top = this.id in tops ? tops[this.id] : 0;
    const bottom = this.tagName === "NAV" ? pillRowBottom : top + 100;
    return { top, bottom, left: 0, right: 0, width: 0, height: 0, x: 0, y: top } as DOMRect;
  });
  for (const key of ["scrollTop", "clientHeight", "scrollHeight"] as const) {
    vi.spyOn(HTMLElement.prototype, key, "get").mockImplementation(function (this: HTMLElement) {
      return this.dataset.testScroller ? scrollMetrics[key] : 0;
    });
  }
  // The pill row counts as drawn (jsdom has no layout, so offsetParent is null by default).
  vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.parentElement;
  });
}

function Page({ trailing }: { trailing?: React.ReactNode }) {
  return (
    <div data-test-scroller="1" style={{ overflowY: "auto" }}>
      <SettingsFrame
        header={<h1>Settings</h1>}
        pills={<JumpPills items={ITEMS} label="Jump to a section" trailing={trailing} />}
      >
        <SettingsColumns
          sticky
          sideFrom="tab"
          main={ITEMS.map((i) => (
            <SettingsSection key={i.id} id={i.id} label={i.label}>
              <BentoBox title={i.label}>
                <p>{i.label} content</p>
              </BentoBox>
            </SettingsSection>
          ))}
          side={
            <BentoBox title="About" tone="side">
              <p>Context</p>
            </BentoBox>
          }
        />
      </SettingsFrame>
    </div>
  );
}

const scroller = () => document.querySelector<HTMLElement>("[data-test-scroller]")!;
const marked = () =>
  screen
    .getAllByRole("link")
    .filter((a) => a.getAttribute("aria-current") === "location")
    .map((a) => a.textContent);

async function scrollTo(next: Partial<typeof scrollMetrics>, nextTops: Record<string, number>) {
  scrollMetrics = { ...scrollMetrics, ...next };
  tops = nextTops;
  await act(async () => {
    fireEvent.scroll(scroller());
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  tops = {};
  pillRowBottom = 120;
  scrollMetrics = { scrollTop: 0, clientHeight: 800, scrollHeight: 3000 };
});

describe("JumpPills", () => {
  it("renders in-page links in a named nav, the first one marked at the top", () => {
    stubLayout();
    tops = { investing: 200, preferences: 900, maintenance: 1600 };
    render(<Page />);
    const nav = screen.getByRole("navigation", { name: "Jump to a section" });
    expect(nav.className).toContain("hidden");
    expect(nav.className).toContain("tab:flex");
    expect(screen.getByRole("link", { name: "Preferences" }).getAttribute("href")).toBe(
      "#preferences",
    );
    expect(marked()).toEqual(["Investing"]);
  });

  it("marks the section whose top passed the line below the pinned row", async () => {
    stubLayout();
    tops = { investing: 200, preferences: 900, maintenance: 1600 };
    render(<Page />);
    // The line is the row's bottom (120) + 24 = 144.
    await scrollTo({ scrollTop: 800 }, { investing: -600, preferences: 140, maintenance: 800 });
    expect(marked()).toEqual(["Preferences"]);
    await scrollTo({ scrollTop: 820 }, { investing: -620, preferences: 150, maintenance: 780 });
    expect(marked()).toEqual(["Investing"]);
  });

  it("marks the last pill at the page end", async () => {
    stubLayout();
    render(<Page />);
    await scrollTo(
      { scrollTop: 2200, clientHeight: 800, scrollHeight: 3000 },
      { investing: -2000, preferences: -1300, maintenance: 400 },
    );
    expect(marked()).toEqual(["Maintenance"]);
  });

  it("a click marks its pill at once and holds it until the user scrolls by hand", async () => {
    stubLayout();
    tops = { investing: 200, preferences: 900, maintenance: 1600 };
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
    const replaceState = vi.spyOn(window.history, "replaceState");
    render(<Page />);

    fireEvent.click(screen.getByRole("link", { name: "Maintenance" }));
    expect(marked()).toEqual(["Maintenance"]);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
    // Keeps the router's own history state; the hash is not a history step.
    expect(replaceState).toHaveBeenLastCalledWith(window.history.state, "", "#maintenance");
    expect(document.activeElement?.id).toBe("maintenance");

    // The smooth scroll passes Preferences: the hold wins over the spy.
    await scrollTo({ scrollTop: 700 }, { investing: -500, preferences: 130, maintenance: 900 });
    expect(marked()).toEqual(["Maintenance"]);

    // A hand scroll hands back to the spy.
    await act(async () => {
      fireEvent.wheel(window);
    });
    expect(marked()).toEqual(["Preferences"]);
  });

  it("scroll keys, touch and the scrollbar end the hold; keys typed in a field do not", async () => {
    stubLayout();
    tops = { investing: 200, preferences: 900, maintenance: 1600 };
    render(<Page />);
    const field = document.createElement("input");
    document.body.append(field);

    fireEvent.click(screen.getByRole("link", { name: "Maintenance" }));
    fireEvent.keyDown(field, { key: " " });
    expect(marked()).toEqual(["Maintenance"]);
    fireEvent.keyDown(window, { key: "PageDown" });
    expect(marked()).toEqual(["Investing"]);

    fireEvent.click(screen.getByRole("link", { name: "Maintenance" }));
    fireEvent.touchMove(window);
    expect(marked()).toEqual(["Investing"]);

    fireEvent.click(screen.getByRole("link", { name: "Maintenance" }));
    fireEvent.pointerDown(screen.getByText("Investing content"));
    expect(marked()).toEqual(["Maintenance"]);
    fireEvent.pointerDown(scroller());
    expect(marked()).toEqual(["Investing"]);
    field.remove();
  });

  it("jumps without smooth scrolling under reduced motion", () => {
    stubLayout();
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
    render(<Page />);
    fireEvent.click(screen.getByRole("link", { name: "Preferences" }));
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
    window.matchMedia = original;
  });

  it("writes its height into --jump-h on the frame, and a trailing pill sits apart", () => {
    stubLayout();
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(60);
    render(<Page trailing={<button type="button">Admin</button>} />);
    const frame = document.querySelector<HTMLElement>("[data-settings-frame]")!;
    expect(frame.style.getPropertyValue("--jump-h")).toBe("60px");
    const admin = screen.getByRole("button", { name: "Admin" });
    expect(admin.parentElement?.className).toContain("ml-auto");
  });

  it("arriving with a section hash lands it and marks its pill", async () => {
    stubLayout();
    tops = { investing: 200, preferences: 900, maintenance: 1600 };
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
    window.history.replaceState(null, "", "#maintenance");
    render(<Page />);
    expect(marked()).toEqual(["Maintenance"]);
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    window.history.replaceState(null, "", "#");
  });

  it("ignores a hash that is not one of its sections", () => {
    stubLayout();
    tops = { investing: 200, preferences: 900, maintenance: 1600 };
    window.history.replaceState(null, "", "#elsewhere");
    render(<Page />);
    expect(marked()).toEqual(["Investing"]);
    window.history.replaceState(null, "", "#");
  });

  it("a click on a pill without a section on the page leaves the link alone", () => {
    stubLayout();
    render(<JumpPills items={[{ id: "missing", label: "Missing" }]} label="Jump" />);
    const link = screen.getByRole("link", { name: "Missing" });
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe("JumpPills alert", () => {
  it("marks a pill with the alert icon and appends the alert to its name", () => {
    stubLayout();
    render(
      <JumpPills
        label="Jump to a section"
        items={[
          { id: "overview", label: "Overview" },
          { id: "jobs", label: "Jobs", alert: "1 failed" },
        ]}
      />,
    );
    const jobs = screen.getByRole("link", { name: "Jobs, 1 failed" });
    expect(jobs).toHaveAttribute("title", "1 failed");
    // The alert icon is ink (DESIGN.md: never the loss red for attention); its shape and the
    // name carry it.
    const icon = jobs.querySelector("svg.lucide-triangle-alert");
    expect(icon).not.toBeNull();
    expect(icon!.getAttribute("class")).not.toMatch(/destructive/);
    // A pill without an alert renders exactly as before.
    const overview = screen.getByRole("link", { name: "Overview" });
    expect(overview).not.toHaveAttribute("aria-label");
    expect(overview.querySelector("svg")).toBeNull();
  });
});

describe("SettingsColumns", () => {
  it("lays out main and side with the 22rem column from 1200px (18rem from 760px for Settings)", () => {
    render(
      <>
        <SettingsColumns main={<p>Main A</p>} side={<p>Side A</p>} />
        <SettingsColumns main={<p>Main B</p>} side={<p>Side B</p>} sideFrom="tab" />
        <SettingsColumns main={<p>Main C</p>} />
      </>,
    );
    const a = screen.getByText("Main A").parentElement!.parentElement!;
    expect(a.className).toContain("desk:grid-cols-[minmax(0,1fr)_22rem]");
    expect(a.className).not.toContain("tab:grid-cols");
    const b = screen.getByText("Main B").parentElement!.parentElement!;
    expect(b.className).toContain("tab:grid-cols-[minmax(0,1fr)_18rem]");
    // Side content follows its main box in the DOM, so it stacks under it below the breakpoint.
    expect(a.lastElementChild?.textContent).toBe("Side A");
    expect(document.querySelectorAll("[data-slot=settings-side]")).toHaveLength(2);
  });

  function stubSide(sideHeight: number, viewport: number) {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.dataset.slot === "settings-side" ? sideHeight : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.dataset.testScroller ? viewport : 0;
    });
    const real = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
      const style = real(el, pseudo);
      if ((el as HTMLElement).dataset?.slot === "settings-side") {
        return { ...style, top: "144px", getPropertyValue: style.getPropertyValue } as never;
      }
      return style;
    });
  }

  function Sticky() {
    return (
      <div data-test-scroller="1" style={{ overflowY: "auto" }}>
        <SettingsColumns sticky main={<p>Main</p>} side={<p>Side</p>} />
      </div>
    );
  }

  it("is sticky while the side column fits below the pinned row", () => {
    // Pinned row ends at 140 (sticky top 144 - 4): 900 - 140 - 16 = 744 available.
    stubSide(700, 900);
    render(<Sticky />);
    const side = document.querySelector<HTMLElement>("[data-slot=settings-side]")!;
    expect(side.dataset.sticky).toBe("true");
    expect(side.className).toContain("desk:sticky");
    expect(side.style.top).toBe("calc(var(--topbar-h) + var(--jump-h, 0px) + 4px)");
  });

  it("scrolls with the page when it does not fit, and is never a scroll container", () => {
    stubSide(800, 900);
    render(<Sticky />);
    const side = document.querySelector<HTMLElement>("[data-slot=settings-side]")!;
    expect(side.dataset.sticky).toBe("false");
    expect(side.className).not.toContain("sticky");
    expect(side.className).not.toMatch(/overflow|max-h/);
  });

  it("re-checks on resize", async () => {
    stubSide(800, 900);
    render(<Sticky />);
    const side = document.querySelector<HTMLElement>("[data-slot=settings-side]")!;
    expect(side.dataset.sticky).toBe("false");
    vi.restoreAllMocks();
    stubSide(800, 1080);
    await act(async () => {
      window.dispatchEvent(new Event("resize"));
    });
    await waitFor(() => expect(side.dataset.sticky).toBe("true"));
  });

  it("re-checks when the pinned row's height changes", async () => {
    stubSide(800, 900);
    render(<Sticky />);
    const side = document.querySelector<HTMLElement>("[data-slot=settings-side]")!;
    expect(side.dataset.sticky).toBe("false");
    vi.restoreAllMocks();
    stubSide(700, 900);
    await act(async () => {
      window.dispatchEvent(new Event(PINNED_CHANGE_EVENT));
    });
    expect(side.dataset.sticky).toBe("true");
  });

  it("without `sticky` the side column never sticks", () => {
    stubSide(100, 900);
    render(
      <div data-test-scroller="1" style={{ overflowY: "auto" }}>
        <SettingsColumns main={<p>Main</p>} side={<p>Side</p>} />
      </div>,
    );
    const side = document.querySelector<HTMLElement>("[data-slot=settings-side]")!;
    expect(side.dataset.sticky).toBe("false");
  });
});

describe("scrollParent", () => {
  it("finds the nearest scrolling ancestor, else the document", () => {
    render(
      <div data-test-scroller="1" style={{ overflowY: "scroll" }}>
        <div>
          <span>inside</span>
        </div>
      </div>,
    );
    expect(scrollParent(screen.getByText("inside"))).toBe(scroller());
    const loose = document.createElement("span");
    document.body.append(loose);
    expect(scrollParent(loose)).toBe(document.scrollingElement ?? document.documentElement);
    loose.remove();
  });
});

describe("SettingsSection", () => {
  it("is a named, focusable jump target that lands below the pinned row", () => {
    render(
      <SettingsSection id="assistant" label="Assistant and access">
        <p>x</p>
      </SettingsSection>,
    );
    const section = screen.getByRole("region", { name: "Assistant and access" });
    expect(section.id).toBe("assistant");
    expect(section.tabIndex).toBe(-1);
    expect(section.className).toContain("scroll-mt-[calc(var(--topbar-h)+var(--jump-h,0px)+16px)]");
  });
});

describe("BentoBox tones", () => {
  it("the side tone is the quiet secondary box", () => {
    render(
      <>
        <BentoBox title="Main">x</BentoBox>
        <BentoBox title="Side" tone="side">
          y
        </BentoBox>
      </>,
    );
    const main = screen.getByRole("region", { name: "Main" });
    const side = screen.getByRole("region", { name: "Side" });
    expect(main.className).toContain("bg-card");
    expect(side.className).not.toContain("bg-card");
    expect(side.className).toContain("shadow-[inset_0_0_0_1px_var(--line)]");
  });
});

describe("SettingsMenu / MenuTile", () => {
  it("renders glanceable link boxes with title, value, status and alert mark", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <SettingsMenu label="Settings">
          <MenuTile
            href="/settings/accounts"
            title="Accounts"
            value="People and depots"
            status="2 need attention"
            alert
          />
          <MenuTile href="/settings/investing" title="Investing" value="Germany" />
        </SettingsMenu>
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("navigation", { name: "Settings" })).toBeTruthy();
    const accounts = screen.getByRole("link", { name: /Accounts/ });
    expect(accounts.getAttribute("href")).toBe("/settings/accounts");
    expect(accounts.textContent).toContain("2 need attention");
    expect(accounts.querySelectorAll("svg")).toHaveLength(2); // alert mark + chevron
    const investing = screen.getByRole("link", { name: /Investing/ });
    expect(investing.querySelectorAll("svg")).toHaveLength(1); // chevron only
    expect(screen.getByRole("heading", { name: "Accounts" })).toBeTruthy();
  });
});

describe("SettingsColumns interleave (Reports › Savings, round 8)", () => {
  it("dissolves both columns below 1200px so side boxes can sit between main boxes", () => {
    const { container } = render(
      <SettingsColumns
        interleave
        sideTwoUp
        main={<div className="max-desk:order-1">lead</div>}
        side={<div className="max-desk:order-2">settings</div>}
      />,
    );
    const main = container.querySelector('[data-slot="settings-main"]')!;
    const side = container.querySelector('[data-slot="settings-side"]')!;
    expect(main.className).toContain("max-desk:contents");
    expect(side.className).toContain("max-desk:contents");
    // Interleaving replaces the two-up side grid.
    expect(side.className).not.toContain("tab:max-desk:grid-cols-2");
  });

  it("keeps the two columns by default", () => {
    const { container } = render(<SettingsColumns sideTwoUp main={<div />} side={<div />} />);
    expect(container.querySelector('[data-slot="settings-main"]')!.className).not.toContain(
      "contents",
    );
    expect(container.querySelector('[data-slot="settings-side"]')!.className).toContain(
      "tab:max-desk:grid-cols-2",
    );
  });
});
