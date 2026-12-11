import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { CorporateAction } from "@portfolio/api-client";
import messages from "../messages/en.json";
import { Dialog } from "../src/components/ui/dialog";
import { CaSheetContent } from "../src/components/corporate-actions/ca-sheet-content";

afterEach(cleanup);

const ca: CorporateAction = {
  id: "ca1",
  instrumentId: "i1",
  type: "split",
  ratio: "2",
  exDate: "2026-01-02",
  terms: null,
};

function renderSheet(confirmDelete: boolean) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog open>
        <CaSheetContent
          ca={ca}
          type="split"
          onTypeChange={vi.fn()}
          ratio="2"
          onRatioChange={vi.fn()}
          exDate="2026-01-02"
          onExDateChange={vi.fn()}
          busy={false}
          confirmDelete={confirmDelete}
          onConfirmDeleteChange={vi.fn()}
          onClose={vi.fn()}
          onSave={vi.fn()}
          onDelete={vi.fn()}
          TYPES={["split"]}
          tc={(k) => k}
          tt={(k) => k}
        />
      </Dialog>
    </NextIntlClientProvider>,
  );
}

describe("CaSheetContent delete", () => {
  it("the Delete starter is neutral, with its icon beside the label", () => {
    renderSheet(false);
    const del = screen.getByRole("button", { name: "delete" });
    expect(del.className).not.toMatch(/destructive/);
    expect(del.querySelector("svg.lucide-trash-2")).not.toBeNull();
  });

  it("the confirm step is the red one", () => {
    renderSheet(true);
    expect(screen.getByRole("button", { name: "delete" })).toHaveClass("bg-destructive-fill");
  });
});
