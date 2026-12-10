import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import messages from "../messages/en.json";

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async () => (key: keyof typeof messages.Offline) => messages.Offline[key],
}));

import OfflinePage from "../src/app/[locale]/offline/page";

describe("/offline", () => {
  it("puts its content inside the main landmark", async () => {
    render(await OfflinePage({ params: Promise.resolve({ locale: "en" }) }));
    expect(screen.getByRole("main")).toContainElement(
      screen.getByRole("heading", { level: 1, name: messages.Offline.title }),
    );
  });
});
