import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import id from "../messages/id.json";

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({
    getPushConfig: async () => ({ enabled: true, publicKey: "AQIDBA" }),
  }),
}));
vi.mock("@/components/ui/save-toast", () => ({
  useSaveToast: () => ({ saved: vi.fn(), failed: vi.fn(), done: vi.fn() }),
}));

import { SettingRow } from "../src/components/settings-page/parts";
import { BenchmarksField, RiskFreeRateField } from "../src/components/settings-page/investing";
import { PushNotificationsToggle } from "../src/components/settings-sections/push-notifications-toggle";

const P = en.SettingsPage;
const S = en.Settings;

function wrap(node: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      {node}
    </NextIntlClientProvider>,
  );
}

const aboutName = (setting: string) => P.aboutSetting.replace("{setting}", setting);

/** The long hint is nowhere on the page until its "?" is pressed. */
function expectBehindButton(label: string, hint: string) {
  const button = screen.getByRole("button", { name: aboutName(label) });
  expect(button).toHaveClass("size-hit", "tab:hidden");
  expect(screen.queryByText(hint)).toBeNull();
  fireEvent.click(button);
  expect(screen.getByRole("dialog", { name: aboutName(label) })).toHaveTextContent(hint);
}

describe("SettingRow hints", () => {
  it("puts a long hint behind a ? that Esc closes, returning focus", async () => {
    wrap(
      <SettingRow label="Shortcuts" longHint="A long explanation.">
        control
      </SettingRow>,
    );
    expect(screen.queryByText("A long explanation.")).toBeNull();
    const button = screen.getByRole("button", { name: aboutName("Shortcuts") });
    button.focus();
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("A long explanation.")).toBeInTheDocument();

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("closes on a click outside", async () => {
    wrap(
      <SettingRow label="Shortcuts" longHint="A long explanation.">
        control
      </SettingRow>,
    );
    fireEvent.click(screen.getByRole("button", { name: aboutName("Shortcuts") }));
    // Radix starts listening for outside presses a tick after opening.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps a one-line hint inline, with no button", () => {
    wrap(
      <SettingRow label="Currency" hint="One line.">
        control
      </SettingRow>,
    );
    expect(screen.getByText("One line.")).toHaveClass("tab:hidden");
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the long Settings hints", () => {
  it("hides the risk-free rate and benchmark hints behind ?", () => {
    wrap(<RiskFreeRateField rate={null} />);
    expectBehindButton(S.riskFreeRateLabel, S.riskFreeRateHint);
  });

  it("hides the benchmark hint behind ?", () => {
    wrap(<BenchmarksField symbols={[]} />);
    expectBehindButton(S.benchmarkSymbolLabel, S.benchmarkSymbolHint);
  });

  it("hides the notifications hint behind ?", async () => {
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", { permission: "default" });
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription: async () => null } }) },
    });
    wrap(<PushNotificationsToggle />);
    await screen.findByRole("button", { name: aboutName(S.notificationsLabel) });
    expectBehindButton(S.notificationsLabel, S.notificationsHint);
    vi.unstubAllGlobals();
  });
});

describe("hint policy", () => {
  it.each(["displayCurrencyShort", "retirementAgeShort", "historyShort", "installHint"] as const)(
    "keeps the inline hint %s to one line",
    (key) => {
      expect(en.SettingsPage[key].length).toBeLessThanOrEqual(60);
      expect(id.SettingsPage[key].length).toBeLessThanOrEqual(75);
    },
  );
});
