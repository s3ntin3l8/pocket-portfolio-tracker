import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
// The frame is tested on its own (report-frame.test.tsx); here only the skeleton matters.
vi.mock("@/components/reports/frame/report-frame", () => ({
  ReportFrame: ({ title, children }: { title: string; children?: React.ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

import Loading from "../src/app/[locale]/(app)/reports/documents/loading";

describe("reports/documents loading skeleton", () => {
  it("renders the frame's title and an aria-hidden placeholder with skeleton blocks", async () => {
    render(await Loading());
    expect(screen.getByRole("heading", { name: "title" })).toBeInTheDocument();
    const root = screen.getByTestId("reports-documents-loading");

    expect(root).toHaveAttribute("aria-hidden", "true");
    // Each Skeleton renders one aria-hidden shimmer overlay; count those, not styling classes.
    expect(root.querySelectorAll("[aria-hidden]").length).toBeGreaterThan(5);
  });
});
