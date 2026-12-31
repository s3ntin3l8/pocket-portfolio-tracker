import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../messages/en.json";
import { SavingsExport } from "../src/components/reports/savings/savings-export";

const { exportContributionsCsv, showSaveToast } = vi.hoisted(() => ({
  exportContributionsCsv: vi.fn(),
  showSaveToast: vi.fn(),
}));

vi.mock("@/lib/api", () => ({ useApiClient: () => ({ exportContributionsCsv }) }));
vi.mock("@/components/ui/save-toast", () => ({ showSaveToast }));

function renderExport(scope: { portfolioId?: string; holderId?: string } = {}) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SavingsExport {...scope} />
    </NextIntlClientProvider>,
  );
  return screen.getByRole("button", { name: "Export CSV" });
}

describe("SavingsExport", () => {
  const createObjectURL = vi.fn(() => "blob:contributions");
  const revokeObjectURL = vi.fn();
  const anchorClick = vi.fn(function (this: HTMLAnchorElement) {
    expect(this.download).toBe("contributions.csv");
    expect(this.href).toBe("blob:contributions");
    expect(this.isConnected).toBe(true);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(anchorClick);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([{}, { holderId: "holder" }, { portfolioId: "depot" }])(
    "downloads the API blob for scope %j",
    async (scope) => {
      let resolve!: (blob: Blob) => void;
      const promise = new Promise<Blob>((done) => {
        resolve = done;
      });
      exportContributionsCsv.mockReturnValueOnce(promise);
      const button = renderExport(scope);

      fireEvent.click(button);
      expect(button).toBeDisabled();
      fireEvent.click(button);
      expect(exportContributionsCsv).toHaveBeenCalledExactlyOnceWith(scope);
      expect(anchorClick).not.toHaveBeenCalled();

      const blob = new Blob(["month,net_contributed"], { type: "text/csv" });
      resolve(blob);
      await waitFor(() => expect(button).toBeEnabled());
      expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(blob);
      expect(anchorClick).toHaveBeenCalledOnce();
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:contributions");
      expect(document.querySelector("a[download]")).toBeNull();
      expect(showSaveToast).not.toHaveBeenCalled();
    },
  );

  it("reports a rejected export and allows another attempt", async () => {
    exportContributionsCsv.mockRejectedValueOnce(new Error("Export failed"));
    const button = renderExport();
    fireEvent.click(button);

    await waitFor(() => expect(button).toBeEnabled());
    expect(showSaveToast).toHaveBeenCalledExactlyOnceWith({
      message: "Could not export contributions",
      tone: "failure",
    });
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();
  });
});
