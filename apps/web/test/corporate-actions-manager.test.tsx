import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import idMessages from "../messages/id.json";
import type { CorporateAction } from "@portfolio/api-client";

const refresh = vi.fn();
const updateCorporateAction = vi.fn(
  async (id: string, input: Partial<CorporateAction>) =>
    ({
      id,
      instrumentId: "i1",
      type: "split",
      ratio: "3",
      exDate: "2026-02-01",
      terms: null,
      ...input,
    }) as never,
);
const deleteCorporateAction = vi.fn(async () => undefined);

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ updateCorporateAction, deleteCorporateAction }),
}));

import { CorporateActionsManager } from "../src/components/corporate-actions-manager";

const m = messages.CorpAction;

const items: CorporateAction[] = [
  {
    id: "ca1",
    instrumentId: "i1",
    type: "split",
    ratio: "2",
    exDate: "2026-02-01",
    terms: null,
  },
];

const multiItems: CorporateAction[] = [
  {
    id: "ca1",
    instrumentId: "i1",
    type: "split",
    ratio: "2",
    exDate: "2026-03-01",
    terms: null,
  },
  {
    id: "ca2",
    instrumentId: "i1",
    type: "bonus",
    ratio: "10",
    exDate: "2026-01-01",
    terms: null,
  },
];

function renderManager(initial = items, isAdmin?: boolean, locale = "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "id" ? idMessages : messages}>
      <CorporateActionsManager items={initial} isAdmin={isAdmin} />
    </NextIntlClientProvider>,
  );
}

describe("CorporateActionsManager", () => {
  beforeEach(() => {
    refresh.mockClear();
    updateCorporateAction.mockClear();
    deleteCorporateAction.mockClear();
  });

  it("submits an edited Indonesian ratio as a canonical decimal", async () => {
    const labels = idMessages.CorpAction;
    renderManager(undefined, true, "id");
    fireEvent.click(screen.getByRole("button", { name: labels.edit }));
    fireEvent.change(screen.getByLabelText(labels.ratio), { target: { value: "2,5" } });
    fireEvent.click(screen.getByRole("button", { name: labels.save }));
    await waitFor(() =>
      expect(updateCorporateAction).toHaveBeenCalledWith(
        "ca1",
        expect.objectContaining({ ratio: "2.5" }),
      ),
    );
  });

  it("drops a trailing decimal point from an edited ratio before saving", async () => {
    renderManager(undefined, true);
    fireEvent.click(screen.getByRole("button", { name: m.edit }));
    fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "2." } });
    fireEvent.click(screen.getByRole("button", { name: m.save }));
    await waitFor(() =>
      expect(updateCorporateAction).toHaveBeenCalledWith(
        "ca1",
        expect.objectContaining({ ratio: "2" }),
      ),
    );
  });

  it("shows the empty message when there are no actions", () => {
    renderManager([]);
    expect(screen.getByText(messages.Instrument.noCorporateActions)).toBeInTheDocument();
  });

  it("hides edit and delete buttons when isAdmin is false", () => {
    renderManager(multiItems, false);
    expect(screen.queryByRole("button", { name: m.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: m.delete })).not.toBeInTheDocument();
    // Data rows should still be visible
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("10")).toBeInTheDocument();
  });

  it("shows edit and delete buttons when isAdmin is true", () => {
    renderManager(multiItems, true);
    // Two rows → two edit buttons and two delete buttons
    expect(screen.getAllByRole("button", { name: m.edit })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: m.delete })).toHaveLength(2);
  });

  it("edits a corporate action's ratio", async () => {
    renderManager(undefined, true);
    fireEvent.click(screen.getByRole("button", { name: m.edit }));
    fireEvent.change(screen.getByLabelText(m.ratio), {
      target: { value: "3" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.save }));

    await waitFor(() => expect(updateCorporateAction).toHaveBeenCalled());
    expect(updateCorporateAction).toHaveBeenCalledWith(
      "ca1",
      expect.objectContaining({ ratio: "3", type: "split" }),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("deletes only after the two-step confirm", async () => {
    renderManager(undefined, true);
    fireEvent.click(screen.getByRole("button", { name: m.delete }));
    expect(deleteCorporateAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: m.delete }));
    await waitFor(() => expect(deleteCorporateAction).toHaveBeenCalledWith("ca1"));
    expect(refresh).toHaveBeenCalled();
  });

  it("renders a table with sortable headers when there are items", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <CorporateActionsManager items={multiItems} />
      </NextIntlClientProvider>,
    );
    // Should render Type, Ratio, Ex-date headers as sort buttons
    expect(screen.getByRole("button", { name: /type/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ratio/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ex.date/i })).toBeInTheDocument();
  });

  it("sorts corporate actions by ex-date ascending when clicked", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <CorporateActionsManager items={multiItems} />
      </NextIntlClientProvider>,
    );
    // Default order: ca1 (split, Mar), ca2 (bonus, Jan)
    const rowsBefore = screen.getAllByRole("row").slice(1);
    // The first row has the first item — split
    expect(rowsBefore[0]).toHaveTextContent("2");

    fireEvent.click(screen.getByRole("button", { name: /ex.date/i }));
    const rowsAfter = screen.getAllByRole("row").slice(1);
    // After asc sort by exDate: ca2 (Jan) first, then ca1 (Mar)
    expect(rowsAfter[0]).toHaveTextContent("10");
    expect(rowsAfter[1]).toHaveTextContent("2");
  });

  it("sorts corporate actions by ratio numerically", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <CorporateActionsManager items={multiItems} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /ratio/i }));
    const rows = screen.getAllByRole("row").slice(1);
    // asc: ratio 2 (split) first, then 10 (bonus)
    expect(rows[0]).toHaveTextContent("2");
    expect(rows[1]).toHaveTextContent("10");
  });

  // The narrow-box card list opens CaSheetContent on tap — a separate path
  // from the desktop table's inline row-editing above, and previously untested.
  describe("mobile card → overlay chrome (#625 migration)", () => {
    function openMobileCard() {
      const { container } = renderManager(undefined, true);
      // Both the desktop table and the mobile card list render "Split" (CSS-hidden per
      // viewport, not conditionally mounted — same badge text, two places) — scope to
      // the mobile card list container. The whole card is the role="button" trigger
      // (isAdmin), not a separately labeled button.
      const mobileList = container.querySelector(".\\@min-\\[20rem\\]\\:hidden")!;
      const badge = Array.from(mobileList.querySelectorAll("span")).find(
        (el) => el.textContent === messages.TxType.split,
      )!;
      fireEvent.click(badge.closest('[role="button"]')!);
    }

    it("opens the editor as a DialogContent sized sm, full-screen on mobile", () => {
      openMobileCard();
      const content = screen.getByRole("dialog");
      expect(content.className).toContain("md:max-w-[480px]");
      expect(content.className).toContain("inset-0");
    });

    it("shows the mobile back-chevron header with the edit title", () => {
      openMobileCard();
      expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
      expect(screen.getAllByRole("heading", { name: m.edit }).length).toBeGreaterThan(0);
    });

    it("keeps save+cancel in DialogContent's persistent footer, delete in-flow", async () => {
      openMobileCard();
      const saveBtn = screen.getByRole("button", { name: m.save });
      expect(saveBtn.closest('[data-slot="dialog-footer"]')).not.toBeNull();

      fireEvent.click(screen.getByRole("button", { name: m.delete }));
      const confirmBtn = await screen.findByRole("button", { name: m.delete });
      expect(confirmBtn.closest('[data-slot="dialog-footer"]')).toBeNull();
    });

    it("saves an edit made from the mobile sheet", async () => {
      openMobileCard();
      fireEvent.change(screen.getByLabelText(m.ratio), { target: { value: "5" } });
      fireEvent.click(screen.getByRole("button", { name: m.save }));

      await waitFor(() => expect(updateCorporateAction).toHaveBeenCalled());
      expect(updateCorporateAction).toHaveBeenCalledWith(
        "ca1",
        expect.objectContaining({ ratio: "5" }),
      );
    });
  });
});
