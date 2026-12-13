import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render as rtlRender, cleanup, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import {
  DIALOG_SAFE_SIDES,
  DIALOG_SAFE_TOP,
  Dialog,
  DialogContent,
  DialogTitle,
} from "../src/components/ui/dialog";
import { useSheetFooter, useSheetFooterChrome } from "../src/components/ui/sheet";
import {
  FullScreenOverlayProvider,
  useAnyFullScreenOverlayOpen,
} from "../src/components/full-screen-overlay";

afterEach(cleanup);

// DialogContent / SheetContent read their close/back labels from the A11y namespace.
const withIntl = (ui: ReactElement) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    {ui}
  </NextIntlClientProvider>
);
const render = (ui: ReactElement) => {
  const result = rtlRender(withIntl(ui));
  return { ...result, rerender: (next: ReactElement) => result.rerender(withIntl(next)) };
};

// JSDOM doesn't evaluate media queries, so "full-screen on mobile, centered on desktop"
// is asserted via the responsive Tailwind classes themselves (max-md:/md:), matching how
// this codebase already tests other CSS-only responsive splits (e.g. transactions-table's
// dual-rendered mobile/desktop search inputs).
describe("DialogContent", () => {
  it("defaults to full-screen-on-mobile geometry at the sm size", () => {
    render(
      <Dialog open>
        <DialogContent data-testid="content">
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const el = screen.getByTestId("content");
    expect(el.className).toContain("inset-0");
    expect(el.className).toContain("rounded-none");
    expect(el.className).toContain("md:rounded-xl");
    expect(el.className).toContain("md:max-w-[480px]");
  });

  // The installed app draws under the status bar, so a full-screen dialog pads its own top.
  describe("top safe area", () => {
    const INSET = "max-md:pt-[env(safe-area-inset-top)]";
    const INSET_PADDED = "max-md:pt-[calc(1.5rem+env(safe-area-inset-top))]";

    it("adds the inset to an unstructured full-screen dialog's own padding", () => {
      render(
        <Dialog open>
          <DialogContent data-testid="content">
            <DialogTitle>Title</DialogTitle>
          </DialogContent>
        </Dialog>,
      );
      const classes = screen.getByTestId("content").className.split(" ");
      expect(classes).toContain(INSET_PADDED);
      expect(classes).not.toContain(INSET);
      expect(screen.getByRole("button", { name: "Close" }).className).toContain(
        "max-md:top-[calc(1rem+env(safe-area-inset-top))]",
      );
    });

    it("pads a structured dialog above its mobile header", () => {
      render(
        <Dialog open>
          <DialogContent data-testid="content" mobileHeader={{ title: "Edit" }}>
            <DialogTitle className="sr-only">Edit</DialogTitle>
          </DialogContent>
        </Dialog>,
      );
      expect(screen.getByTestId("content").className.split(" ")).toContain(INSET);
    });

    // `p-0` alone would keep the padded variant (a `max-md:` class outlives it), which is 1.5rem
    // of card above the caller's own header on every phone.
    it("is the inset alone for a caller with its own header and DIALOG_SAFE_TOP", () => {
      render(
        <Dialog open>
          <DialogContent data-testid="content" hideClose className={`p-0 ${DIALOG_SAFE_TOP.md}`}>
            <DialogTitle>Title</DialogTitle>
          </DialogContent>
        </Dialog>,
      );
      const classes = screen.getByTestId("content").className.split(" ");
      expect(classes).toContain("p-0");
      expect(classes).toContain(INSET);
      expect(classes).not.toContain(INSET_PADDED);
    });

    it.each([
      ["add-flow/add-overlay.tsx", "DIALOG_SAFE_TOP.tab"],
      ["reports/frame/report-detail.tsx", "DIALOG_SAFE_TOP.md"],
      ["transaction-detail-sheet.tsx", "DIALOG_SAFE_TOP.md"],
    ])("%s zeroes the padding and declares the inset", (file, token) => {
      const source = readFileSync(join(__dirname, "../src/components", file), "utf8");
      expect(source).toContain("overflow-hidden p-0");
      expect(source).toContain(token);
      expect(source).toMatch(new RegExp(`${token},\\s+DIALOG_SAFE_SIDES`));
    });

    it("follows the panel's own breakpoint", () => {
      render(
        <Dialog open>
          <DialogContent data-testid="content" placement="panel" mobileHeader={{ title: "Add" }}>
            <DialogTitle className="sr-only">Add</DialogTitle>
          </DialogContent>
        </Dialog>,
      );
      expect(screen.getByTestId("content").className.split(" ")).toContain(
        "max-tab:pt-[env(safe-area-inset-top)]",
      );
    });

    it.each([
      ["a centered confirm", { fullScreenOnMobile: false }],
      ["a bottom sheet", { placement: "sheet" as const }],
    ])("leaves %s alone", (_name, props) => {
      render(
        <Dialog open>
          <DialogContent data-testid="content" {...props}>
            <DialogTitle>Title</DialogTitle>
          </DialogContent>
        </Dialog>,
      );
      expect(screen.getByTestId("content").className).not.toContain("safe-area-inset-top");
      const close = screen.getByRole("button", { name: "Close" });
      expect(close.className).toContain("top-4");
      expect(close.className).not.toContain("safe-area-inset-top");
    });
  });

  describe("bottom safe area", () => {
    const BODY = "max-md:pb-[max(1rem,env(safe-area-inset-bottom))]";
    const PADDED = "pb-[max(1.5rem,env(safe-area-inset-bottom))]";
    const open = (props: React.ComponentProps<typeof DialogContent>) => {
      render(
        <Dialog open>
          <DialogContent data-testid="content" {...props}>
            <DialogTitle>Title</DialogTitle>
            <span data-testid="child" />
          </DialogContent>
        </Dialog>,
      );
      return {
        content: screen.getByTestId("content").className.split(" "),
        body: screen.getByTestId("child").parentElement!.className.split(" "),
      };
    };

    it("pads the scrolling body of a full-screen dialog without a footer", () => {
      expect(open({ mobileHeader: { title: "T" } }).body).toContain(BODY);
    });

    it("follows the panel's breakpoint", () => {
      expect(open({ placement: "panel", mobileHeader: { title: "T" } }).body).toContain(
        "max-tab:pb-[max(1rem,env(safe-area-inset-bottom))]",
      );
    });

    it("pads an unstructured full-screen dialog, which scrolls itself", () => {
      expect(open({}).content).toContain(PADDED);
    });

    it("leaves a dialog with a footer to its footer bar", () => {
      const { content, body } = open({ mobileHeader: { title: "T" }, footer: <span>f</span> });
      expect([...content, ...body].join(" ")).not.toContain("pb-[");
    });

    it("leaves a body that owns its scroll region alone", () => {
      expect(
        open({ mobileHeader: { title: "T" }, bodyClassName: "flex" }).body.join(" "),
      ).not.toContain("pb-[");
    });

    it.each([
      ["a centered confirm", { fullScreenOnMobile: false }],
      ["a bottom sheet", { placement: "sheet" as const }],
    ])("leaves %s alone", (_name, props) => {
      expect(open(props).content.join(" ")).not.toContain("safe-area-inset");
    });

    it("gives way to a caller's p-0", () => {
      expect(open({ className: "p-0" }).content.join(" ")).not.toMatch(/(^| )p[lrb]-\[/);
    });
  });

  // The p-0 overlays render their own bodies, so the primitive's bottom padding never reaches them.
  it.each([
    ["add-flow/add-overlay.tsx", /pb-\[max\(1\.5rem,env\(safe-area-inset-bottom\)\)\]/],
    ["transaction-detail-sheet.tsx", /pb-\[max\(1\.75rem,env\(safe-area-inset-bottom\)\)\]/],
    // Only without a footer: a `foot` bar below the body pads itself.
    [
      "reports/frame/report-detail.tsx",
      /!foot && "max-md:pb-\[max\(1rem,env\(safe-area-inset-bottom\)\)\]"/,
    ],
  ])("%s pads its own body's end clear of the home indicator", (file, padding) => {
    const source = readFileSync(join(__dirname, "../src/components", file), "utf8");
    expect(source).toMatch(padding);
  });

  describe("side safe areas", () => {
    const BAR = [
      "pl-[max(1rem,env(safe-area-inset-left))]",
      "pr-[max(1rem,env(safe-area-inset-right))]",
    ];

    it("pads the header, body and footer of a full-screen dialog", () => {
      render(
        <Dialog open>
          <DialogContent mobileHeader={{ title: "Head" }} footer={<span>f</span>}>
            <DialogTitle className="sr-only">T</DialogTitle>
            <span data-testid="child" />
          </DialogContent>
        </Dialog>,
      );
      const header = screen.getByRole("heading", { level: 1 }).parentElement!;
      const footer = document.querySelector('[data-slot="dialog-footer"]')!;
      for (const bar of [header, footer]) {
        expect(bar.className.split(" ")).toEqual(expect.arrayContaining(BAR));
      }
      expect(screen.getByTestId("child").parentElement!.className.split(" ")).toEqual(
        expect.arrayContaining(DIALOG_SAFE_SIDES.split(" ")),
      );
    });

    it("pads an unstructured full-screen dialog by its own padding or the inset", () => {
      render(
        <Dialog open>
          <DialogContent data-testid="content">
            <DialogTitle>T</DialogTitle>
          </DialogContent>
        </Dialog>,
      );
      expect(screen.getByTestId("content").className.split(" ")).toEqual(
        expect.arrayContaining([
          "pl-[max(1.5rem,env(safe-area-inset-left))]",
          "pr-[max(1.5rem,env(safe-area-inset-right))]",
        ]),
      );
    });

    it("leaves a centered confirm's footer alone", () => {
      render(
        <Dialog open>
          <DialogContent fullScreenOnMobile={false} footer={<span>f</span>}>
            <DialogTitle>T</DialogTitle>
          </DialogContent>
        </Dialog>,
      );
      expect(document.querySelector('[data-slot="dialog-footer"]')!.className).not.toContain(
        "safe-area-inset",
      );
    });
  });

  it.each([
    ["sm", "md:max-w-[480px]"],
    ["md", "md:max-w-[600px]"],
    ["lg", "md:max-w-[880px]"],
    ["xl", "md:max-w-[1080px]"],
  ] as const)("size=%s applies %s", (size, expectedClass) => {
    render(
      <Dialog open>
        <DialogContent data-testid="content" size={size}>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByTestId("content").className).toContain(expectedClass);
  });

  it("fullScreenOnMobile=false stays centered at every width (confirm dialogs)", () => {
    render(
      <Dialog open>
        <DialogContent data-testid="content" fullScreenOnMobile={false}>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const el = screen.getByTestId("content");
    expect(el.className).not.toContain("max-md:");
    expect(el.className).not.toContain("inset-0");
    expect(el.className).toContain("rounded-xl");
    expect(el.className).toContain("max-w-[480px]");
  });

  it("mobileHeader renders a back button and heading without a duplicate DialogTitle id", () => {
    render(
      <Dialog open>
        <DialogContent mobileHeader={{ title: "Create portfolio" }}>
          <DialogTitle className="sr-only">Create portfolio</DialogTitle>
          <p>Body</p>
        </DialogContent>
      </Dialog>,
    );
    // Two headings legitimately exist with the same text: the visible mobile h1
    // (mobileHeader) and the sr-only accessible DialogTitle the caller renders itself.
    const headings = screen.getAllByRole("heading", { name: "Create portfolio" });
    expect(headings).toHaveLength(2);
    expect(headings.some((h) => h.tagName === "H1")).toBe(true);
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    // Exactly one element carries the Dialog's title id — Radix derives it from shared
    // context, so a second DialogTitle-rendered id here would collide with the one
    // above and produce a duplicate id in the DOM.
    const titled = screen.getByText("Create portfolio", { selector: "h1" });
    const srOnlyTitle = screen.getByText("Create portfolio", { selector: ".sr-only" });
    expect(titled.id).not.toBe(srOnlyTitle.id);
  });

  it("hides the floating close button on mobile when mobileHeader is present", () => {
    render(
      <Dialog open>
        <DialogContent mobileHeader={{ title: "T" }}>
          <DialogTitle className="sr-only">T</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const closeButtons = screen.getAllByRole("button", { name: /close|back/i });
    const floatingClose = closeButtons.find(
      (b) => b.querySelector(".sr-only")?.textContent === "Close",
    );
    expect(floatingClose?.className).toContain("max-md:hidden");
  });

  it("keeps a floor of bottom padding in the mobile footer when there is no safe-area inset", () => {
    render(
      <Dialog open>
        <DialogContent footer={<span>Cancel</span>}>
          <DialogTitle>T</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const footer = document.querySelector('[data-slot="dialog-footer"]')!;
    // `env()` alone resolves to 0 on a device without a home indicator, which pinned the
    // composer/buttons to the screen edge.
    expect(footer.className).toContain("max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]");
    expect(footer.className).not.toContain("max-md:pb-[env(");
  });

  it("mobileHeader.actions render in the header row after the title", () => {
    render(
      <Dialog open>
        <DialogContent mobileHeader={{ title: "Assistant", actions: <button>Extra</button> }}>
          <DialogTitle className="sr-only">Assistant</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const heading = screen.getByRole("heading", { name: "Assistant", level: 1 });
    expect(heading.nextElementSibling).toBe(screen.getByRole("button", { name: "Extra" }));
  });

  it("bodyClassName replaces the default scrolling wrapper", () => {
    render(
      <Dialog open>
        <DialogContent footer={<span>f</span>} bodyClassName="flex min-h-0 flex-1 flex-col">
          <DialogTitle>T</DialogTitle>
          <span data-testid="child" />
        </DialogContent>
      </Dialog>,
    );
    const wrapper = screen.getByTestId("child").parentElement!;
    expect(wrapper.className).toBe(`flex min-h-0 flex-1 flex-col ${DIALOG_SAFE_SIDES}`);
  });

  it("provides SheetFooterContext to children when a footer is given", () => {
    function Probe() {
      const footerEl = useSheetFooter();
      return <span data-testid="probe">{footerEl ? "has-footer" : "no-footer"}</span>;
    }
    render(
      <Dialog open>
        <DialogContent footer={<span>Cancel</span>}>
          <DialogTitle>T</DialogTitle>
          <Probe />
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByTestId("probe")).toHaveTextContent("has-footer");
    expect(screen.getByText("Cancel")).toBeInTheDocument();
  });

  it("omits SheetFooterContext when no footer is given", () => {
    function Probe() {
      const footerEl = useSheetFooter();
      return <span data-testid="probe">{footerEl ? "has-footer" : "no-footer"}</span>;
    }
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>T</DialogTitle>
          <Probe />
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByTestId("probe")).toHaveTextContent("no-footer");
  });

  // Regression test: found by review — `condition && <content/>` (a common React
  // idiom for a conditional footer, e.g. ca-sheet-content.tsx's `ca && (<>...</>)`)
  // evaluates to `null`, not `false`, when `condition` is falsy. `hasFooter` used to
  // only special-case `undefined`/`false`, so a `null` footer rendered an empty footer
  // bar (border, padding, safe-area inset) with nothing in it instead of omitting it.
  it("omits the footer bar when footer is null, same as undefined", () => {
    render(
      <Dialog open>
        <DialogContent footer={null}>
          <DialogTitle>T</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    expect(document.querySelector('[data-slot="dialog-footer"]')).toBeNull();
  });

  // A useSheetFooter() consumer needs to know whether the portal target it's landing in
  // is already styled (border/background/padding) so it can decide to portal bare
  // instead of wrapping itself in the same chrome again — see useSheetFooterChrome's
  // doc comment (found live: EditTransactionSheet's submit button double-chromed on
  // mobile before this existed).
  it("marks its footer as already-styled via useSheetFooterChrome, when a footer is given", () => {
    function Probe() {
      const hasChrome = useSheetFooterChrome();
      return <span data-testid="chrome-probe">{hasChrome ? "styled" : "bare"}</span>;
    }
    render(
      <Dialog open>
        <DialogContent footer={<span>Cancel</span>}>
          <DialogTitle>T</DialogTitle>
          <Probe />
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByTestId("chrome-probe")).toHaveTextContent("styled");
  });

  it("does not mark the footer as styled when no footer is given", () => {
    function Probe() {
      const hasChrome = useSheetFooterChrome();
      return <span data-testid="chrome-probe">{hasChrome ? "styled" : "bare"}</span>;
    }
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>T</DialogTitle>
          <Probe />
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByTestId("chrome-probe")).toHaveTextContent("bare");
  });
});

describe("full-screen overlay registration", () => {
  function NavProbe() {
    const open = useAnyFullScreenOverlayOpen();
    return <span data-testid="nav-probe">{open ? "hidden" : "visible"}</span>;
  }

  it("is false outside a provider (no BottomNav to hide)", () => {
    render(<NavProbe />);
    expect(screen.getByTestId("nav-probe")).toHaveTextContent("visible");
  });

  // Regression test: found live — BottomNav was hidden on every route because
  // `AddTransactionMenu` (mounted app-wide by AppShell) renders `<DialogContent>`
  // unconditionally as a child of `<Dialog open={addOpen}>`, not gated behind
  // `open && (...)` the way every other test in this file writes it. Registration used
  // to live in `DialogContent`'s own component body, which mounts as soon as `Dialog`
  // renders regardless of `open` — only the Portal/Content subtree Radix itself gates
  // on `open`. This harness reproduces that exact shape (DialogContent as Dialog's
  // direct, always-rendered child) rather than the conditional-render shape the other
  // tests below use, which never exercised the bug.
  it("stays visible when DialogContent is a closed Dialog's unconditional child", () => {
    render(
      <FullScreenOverlayProvider>
        <NavProbe />
        <Dialog open={false}>
          <DialogContent>
            <DialogTitle>T</DialogTitle>
          </DialogContent>
        </Dialog>
      </FullScreenOverlayProvider>,
    );
    expect(screen.getByTestId("nav-probe")).toHaveTextContent("visible");
  });

  it("hides once that same closed Dialog opens, same unconditional-child shape", () => {
    function Harness({ open }: { open: boolean }) {
      return (
        <FullScreenOverlayProvider>
          <NavProbe />
          <Dialog open={open}>
            <DialogContent>
              <DialogTitle>T</DialogTitle>
            </DialogContent>
          </Dialog>
        </FullScreenOverlayProvider>
      );
    }
    const { rerender } = render(<Harness open={false} />);
    expect(screen.getByTestId("nav-probe")).toHaveTextContent("visible");

    rerender(<Harness open={true} />);
    expect(screen.getByTestId("nav-probe")).toHaveTextContent("hidden");

    rerender(<Harness open={false} />);
    expect(screen.getByTestId("nav-probe")).toHaveTextContent("visible");
  });

  it("reports open while a fullScreenOnMobile DialogContent is mounted, and closes on unmount", () => {
    function Harness({ open }: { open: boolean }) {
      return (
        <FullScreenOverlayProvider>
          <NavProbe />
          <Dialog open={open}>
            {open && (
              <DialogContent>
                <DialogTitle>T</DialogTitle>
              </DialogContent>
            )}
          </Dialog>
        </FullScreenOverlayProvider>
      );
    }
    const { rerender } = render(<Harness open={false} />);
    expect(screen.getByTestId("nav-probe")).toHaveTextContent("visible");

    rerender(<Harness open={true} />);
    expect(screen.getByTestId("nav-probe")).toHaveTextContent("hidden");

    rerender(<Harness open={false} />);
    expect(screen.getByTestId("nav-probe")).toHaveTextContent("visible");
  });

  it("does not register a fullScreenOnMobile={false} dialog (confirms never hide the nav)", () => {
    render(
      <FullScreenOverlayProvider>
        <NavProbe />
        <Dialog open>
          <DialogContent fullScreenOnMobile={false}>
            <DialogTitle>T</DialogTitle>
          </DialogContent>
        </Dialog>
      </FullScreenOverlayProvider>,
    );
    expect(screen.getByTestId("nav-probe")).toHaveTextContent("visible");
  });

  it("stays registered across unrelated parent re-renders (no thrashing)", () => {
    function Harness({ tick }: { tick: number }) {
      return (
        <FullScreenOverlayProvider>
          <NavProbe />
          <span data-testid="tick">{tick}</span>
          <Dialog open>
            <DialogContent>
              <DialogTitle>T</DialogTitle>
            </DialogContent>
          </Dialog>
        </FullScreenOverlayProvider>
      );
    }
    const { rerender } = render(<Harness tick={0} />);
    expect(screen.getByTestId("nav-probe")).toHaveTextContent("hidden");
    for (let tick = 1; tick <= 3; tick++) {
      rerender(<Harness tick={tick} />);
      expect(screen.getByTestId("tick")).toHaveTextContent(String(tick));
      expect(screen.getByTestId("nav-probe")).toHaveTextContent("hidden");
    }
  });
});

// Enter/exit motion lives in the primitive so every call site gets it. Exits are keyed on
// Radix's `data-state="closed"` (Presence waits for animationend); jsdom runs no animations,
// so assert the classes. The reduced-motion override is covered in motion-tokens.test.ts.
describe("DialogContent motion", () => {
  it("fades the scrim and pops the centered card in and out", () => {
    render(
      <Dialog open>
        <DialogContent fullScreenOnMobile={false}>
          <DialogTitle>t</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const content = screen.getByRole("dialog");
    expect(content.className).toContain("data-[state=open]:animate-pop-in");
    expect(content.className).toContain("data-[state=closed]:animate-pop-out");
    const overlay = document.querySelector("[data-state=open].fixed.inset-0");
    expect(overlay?.className).toContain("data-[state=closed]:animate-overlay-out");
  });

  it("slides full-screen mobile dialogs as a page and pops them on desktop", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>t</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const cls = screen.getByRole("dialog").className;
    expect(cls).toContain("data-[state=open]:max-md:animate-page-in");
    expect(cls).toContain("data-[state=open]:md:animate-pop-in");
  });
});
