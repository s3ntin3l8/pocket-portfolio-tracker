import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { Dialog } from "@/components/ui/dialog";
import { useSheetFooter } from "@/components/ui/sheet";
import { createPortal } from "react-dom";
import { AddOverlay } from "@/components/add-flow/add-overlay";
import {
  AddFooter,
  AddHeaderLine,
  AddSideColumn,
  parseAddFlow,
  useAddShell,
  type AddFlow,
} from "@/components/add-flow/slots";

const T = messages.AddFlow;

function mockWide(wide: boolean) {
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({
    matches: wide && q.includes("1400px"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

function renderOverlay(
  children: React.ReactNode,
  { flow = "manual" as AddFlow, onFlowChange = vi.fn(), onClose = vi.fn() } = {},
) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog open onOpenChange={() => {}} backToClose={false}>
        <AddOverlay flow={flow} onFlowChange={onFlowChange} onClose={onClose}>
          {children}
        </AddOverlay>
      </Dialog>
    </NextIntlClientProvider>,
  );
  return { onFlowChange, onClose };
}

const side = () => document.querySelector("[data-add-side]")!;
const body = () => document.querySelector("[data-add-body]")!;
const footer = () => document.querySelector("[data-add-footer]")!;

afterEach(() => mockWide(false));

describe("AddOverlay", () => {
  it("has the pill row, the title, the default line and a footer with Cancel", () => {
    const { onFlowChange, onClose } = renderOverlay(<p>form</p>, { flow: "import" });
    const dialog = screen.getByRole("dialog", { name: T.title.import });
    expect(dialog).toHaveAccessibleDescription(T.line.import);
    const pills = screen.getByRole("radiogroup", { name: T.pills });
    expect(pills).toHaveTextContent(`${T.pill.import}${T.pill.manual}${T.pill.event}`);
    expect(screen.getByRole("radio", { name: T.pill.import })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: T.pill.event }));
    expect(onFlowChange).toHaveBeenCalledWith("event");
    fireEvent.click(screen.getByRole("button", { name: T.cancel }));
    fireEvent.click(screen.getByRole("button", { name: messages.A11y.close }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(body()).toHaveTextContent("form");
  });

  it("is the panel placement: full screen below tab:, the clamp width, half the window from 1400px", () => {
    renderOverlay(null);
    const cls = screen.getByRole("dialog").className;
    expect(cls).toContain("tab:w-[clamp(34rem,40vw,40rem)]");
    expect(cls).toContain("min-[1400px]:w-[min(50vw,54rem)]!");
    expect(cls).toContain("inset-0");
  });
});

describe("AddSideColumn", () => {
  it("is one element after the body that CSS turns into the column from 1400px", () => {
    mockWide(false);
    renderOverlay(
      <>
        <p>fields</p>
        <AddSideColumn>
          <p>receipt</p>
        </AddSideColumn>
      </>,
    );
    // Portalled at every width, so crossing 1400px moves it without remounting it.
    expect(side()).toHaveTextContent("receipt");
    expect(body()).not.toHaveTextContent("receipt");
    expect(body().nextElementSibling).toBe(side());
    expect(side().className).toMatch(/(^| )flex( |$)/);
  });

  it("portals into the 18rem column from 1400px, once", () => {
    mockWide(true);
    renderOverlay(
      <>
        <p>fields</p>
        <AddSideColumn>
          <p>receipt</p>
        </AddSideColumn>
      </>,
    );
    expect(side()).toHaveTextContent("receipt");
    expect(body()).not.toHaveTextContent("receipt");
    expect(screen.getAllByText("receipt")).toHaveLength(1);
    expect(side().className).toContain("min-[1400px]:flex");
    expect(body().parentElement!.className).toContain(
      "min-[1400px]:grid-cols-[minmax(0,1fr)_18rem]",
    );
  });

  it("keeps the column hidden while no body fills it", () => {
    mockWide(true);
    renderOverlay(<p>fields</p>);
    expect(side().className).not.toContain("min-[1400px]:flex");
  });

  it("renders in place outside the overlay", () => {
    render(
      <AddSideColumn>
        <p>alone</p>
      </AddSideColumn>,
    );
    expect(screen.getByText("alone")).toBeInTheDocument();
  });
});

describe("AddHeaderLine and AddFooter", () => {
  it("replace the default line and fill the footer before Cancel", () => {
    renderOverlay(
      <>
        <AddHeaderLine>3 files · 27 drafts found</AddHeaderLine>
        <AddFooter>
          <span>note</span>
        </AddFooter>
      </>,
    );
    const line = document.getElementById("add-overlay-line")!;
    expect(line).toHaveTextContent("3 files · 27 drafts found");
    // The default stays in the DOM, hidden by CSS once the slot has content.
    expect(line.className).toContain(
      "[&:has(>[data-add-line]:not(:empty))>[data-add-default]]:hidden",
    );
    const bar = footer();
    expect(bar.textContent).toBe(`note${T.cancel}`);
  });

  it("render nothing outside the overlay", () => {
    const { container } = render(
      <>
        <AddHeaderLine>line</AddHeaderLine>
        <AddFooter>foot</AddFooter>
      </>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("keep useSheetFooter() working: a submit button lands after Cancel", () => {
    function Submit() {
      const el = useSheetFooter();
      return el ? createPortal(<button type="submit">Save</button>, el) : null;
    }
    renderOverlay(<Submit />);
    expect(footer().textContent).toBe(`${T.cancel}Save`);
    // On phones the bar collapses when neither slot holds anything (Cancel is the ×).
    expect(footer().className).toContain("max-tab:[&:not(:has(>div>*))]:hidden");
  });
});

describe("useAddShell", () => {
  it("exposes the flow, switchFlow and close inside the overlay, null outside", () => {
    let seen: ReturnType<typeof useAddShell> = null;
    function Probe() {
      seen = useAddShell();
      return null;
    }
    const { onFlowChange, onClose } = renderOverlay(<Probe />, { flow: "event" });
    expect(seen!.flow).toBe("event");
    seen!.switchFlow("import");
    seen!.close();
    expect(onFlowChange).toHaveBeenCalledWith("import");
    expect(onClose).toHaveBeenCalled();

    render(<Probe />);
    expect(seen).toBeNull();
  });
});

describe("parseAddFlow", () => {
  it("accepts the three flows only", () => {
    expect(parseAddFlow("import")).toBe("import");
    expect(parseAddFlow("manual")).toBe("manual");
    expect(parseAddFlow("event")).toBe("event");
    expect(parseAddFlow("assistant")).toBeNull();
    expect(parseAddFlow(null)).toBeNull();
  });
});
