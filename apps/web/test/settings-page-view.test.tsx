import { beforeEach, describe, expect, it, vi } from "vitest";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { IntegrityReport } from "@portfolio/api-client";
import messages from "../messages/en.json";

const refresh = vi.fn();
const signOut = vi.fn();
vi.mock("@/components/sign-out-button", () => ({ signOutAndClearCaches: () => signOut() }));
const updateMe = vi.fn(async (_body: unknown) => ({}));
const done = vi.fn();
const saved = vi.fn();

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh, replace: vi.fn() }),
  usePathname: () => "/settings",
  Link: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/scope-link", () => ({
  ScopeLink: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({ useApiClient: () => ({ updateMe }) }));
vi.mock("@/components/ui/save-toast", () => ({
  useSaveToast: () => ({ saved, failed: vi.fn(), done }),
}));
vi.mock("@/lib/use-theme-mode", () => ({
  useThemeMode: () => ({ theme: "dark", mounted: true, setTheme: vi.fn() }),
}));
vi.mock("@/components/change-password", () => ({
  ChangePassword: ({ onDone }: { onDone?: () => void }) => (
    <button type="button" onClick={onDone}>
      submit-password
    </button>
  ),
}));

import {
  AboutBox,
  SettingsView,
  type SettingsSectionView,
} from "../src/components/settings-page/settings-view";
import {
  AccountsBox,
  DataChecksRow,
  ServerBox,
  SignInBox,
} from "../src/components/settings-page/side";
import { SettingsPhoneMenu } from "../src/components/settings-page/menu";
import { IntegritySeed, setIntegrityReport } from "../src/components/settings-page/integrity-store";
import { serverNeedsAttention, serverStatus } from "../src/components/settings-page/status";

const P = messages.SettingsPage;
const S = messages.Settings;

function wrap(node: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {node}
    </NextIntlClientProvider>,
  );
}

const about = { lead: "Lead line.", items: [{ term: "Term", text: "Full text." }] };
const sections: SettingsSectionView[] = [
  { id: "investing", label: "Investing", node: <p>investing body</p>, about },
  { id: "preferences", label: "Preferences", node: <p>preferences body</p>, about },
  { id: "assistant", label: "Assistant and access", node: <p>assistant body</p>, about },
  { id: "maintenance", label: "Maintenance", node: <p>maintenance body</p>, about },
];
const side = {
  accounts: <div>accounts box</div>,
  server: <div>server box</div>,
  signIn: <div>sign-in box</div>,
  dataChecks: <div>checks row</div>,
  version: <div>v1</div>,
};

const report = (findings: number): IntegrityReport => ({
  checkedAt: "2026-06-30T12:00:00.000Z",
  portfolioCount: 2,
  rulesRun: ["A"],
  findings: Array.from({ length: findings }, () => ({
    rule: "R",
    scope: "networth",
    expected: "1",
    actual: "2",
    diff: "1",
    tolerance: "0",
    message: "m",
  })),
  abstentions: [],
});

beforeEach(() => {
  setIntegrityReport(null);
  updateMe.mockClear();
  done.mockClear();
  saved.mockClear();
  signOut.mockClear();
});

describe("SettingsView", () => {
  it("draws the menu at /settings and hides the sections on phones", () => {
    const { container } = wrap(
      <SettingsView
        active={null}
        sections={sections}
        menu={<nav aria-label="menu">menu</nav>}
        admin={null}
        side={side}
      />,
    );
    expect(screen.getByRole("navigation", { name: "menu" }).parentElement).toHaveClass(
      "tab:hidden",
    );
    // Every section is mounted once; on phones the columns are hidden at the menu.
    for (const s of sections) expect(container.querySelectorAll(`#${s.id}`)).toHaveLength(1);
    expect(container.querySelector("#investing")?.closest(".max-tab\\:hidden")).not.toBeNull();
    // No Admin pill for a non-admin.
    expect(screen.queryByRole("link", { name: /Admin/ })).toBeNull();
  });

  it("shows a sub-route's section alone on phones, under a back header", () => {
    const { container } = wrap(
      <SettingsView
        active="preferences"
        sections={sections}
        menu={null}
        admin={null}
        side={side}
      />,
    );
    expect(screen.getByRole("link", { name: P.backToSettings })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(screen.getByRole("heading", { level: 1, name: "Preferences" })).toBeInTheDocument();
    expect(container.querySelector("#preferences")).not.toHaveClass("max-tab:hidden");
    expect(container.querySelector("#investing")).toHaveClass("max-tab:hidden");
    // Preferences ends with the Sign-in box on phones; the other side boxes stay desktop-only.
    expect(screen.getByText("sign-in box").parentElement).not.toHaveClass("max-tab:hidden");
    expect(screen.getByText("accounts box").parentElement).toHaveClass("max-tab:hidden");
  });

  it("keeps the Sign-in box off other phone sub-pages", () => {
    wrap(
      <SettingsView active="investing" sections={sections} menu={null} admin={null} side={side} />,
    );
    expect(screen.getByText("sign-in box").parentElement).toHaveClass("max-tab:hidden");
  });

  it("gives admins the Admin pill, named as needing attention when it does", () => {
    wrap(
      <SettingsView
        active={null}
        sections={sections}
        menu={null}
        admin={{ alert: true }}
        side={side}
      />,
    );
    const pill = screen.getByRole("link", {
      name: `${messages.SettingsFrame.adminPill}, ${P.needsAttention}`,
    });
    expect(pill).toHaveAttribute("href", "/admin");
  });
});

describe("AboutBox", () => {
  it("opens the full text as a dialog and returns focus on Esc and Less", async () => {
    wrap(<AboutBox label="Investing" about={about} />);
    expect(screen.getByText("Lead line.")).toBeInTheDocument();
    const more = screen.getByRole("button", { name: P.aboutMore });
    expect(more).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(more);
    const dialog = screen.getByRole("dialog", { name: "About Investing" });
    expect(within(dialog).getByText("Full text.")).toBeInTheDocument();
    expect(more).toHaveAttribute("aria-expanded", "true");
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: P.aboutLess })).toHaveFocus(),
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(more).toHaveFocus();

    fireEvent.click(more);
    fireEvent.click(screen.getByRole("button", { name: P.aboutLess }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(more).toHaveFocus();
  });

  it("closes on a click outside", () => {
    wrap(<AboutBox label="Investing" about={about} />);
    fireEvent.click(screen.getByRole("button", { name: P.aboutMore }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("side boxes", () => {
  it("links Accounts and Admin, with their status lines", () => {
    wrap(
      <>
        <AccountsBox counts="2 people · 7 depots" attention="1 need attention" />
        <ServerBox line="1 job failed" alert />
      </>,
    );
    expect(screen.getByRole("link", { name: P.manageAccounts })).toHaveAttribute(
      "href",
      "/accounts?from=settings",
    );
    expect(screen.getByText("1 need attention")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: P.openAdmin })).toHaveAttribute("href", "/admin");
    expect(screen.getByText("1 job failed")).toBeInTheDocument();
  });

  it("saves the login name on blur and refuses a blank one", async () => {
    wrap(
      <SignInBox
        name="Sample Investor"
        email="investor@example.com"
        authLine="Signed in"
        passwordAvailable={false}
      />,
    );
    expect(screen.queryByRole("button", { name: P.changeAction })).toBeNull();
    const input = screen.getByLabelText(P.loginName);
    fireEvent.change(input, { target: { value: "  " } });
    fireEvent.blur(input);
    expect(await screen.findByText(P.loginNameRequired)).toBeInTheDocument();
    expect(updateMe).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "Sample Person" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(updateMe).toHaveBeenCalledWith({ name: "Sample Person" }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
  });

  it("changes the password in a dialog and confirms with the toast", async () => {
    wrap(
      <SignInBox name={null} email="investor@example.com" authLine="Signed in" passwordAvailable />,
    );
    // No name: the email stands in.
    expect(screen.getAllByText("investor@example.com").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: P.changeAction }));
    fireEvent.click(await screen.findByRole("button", { name: "submit-password" }));
    expect(done).toHaveBeenCalledWith(S.passwordChanged);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says the data checks have not run yet, then follows the session's report", () => {
    wrap(<DataChecksRow />);
    expect(screen.getByText(P.checksNotRun)).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "#maintenance");
    act(() => setIntegrityReport(report(2)));
    expect(screen.getByText("Data checks: 2 failed")).toBeInTheDocument();
    act(() => setIntegrityReport(report(0)));
    expect(screen.getByText(P.checksClear)).toBeInTheDocument();
  });

  it("never calls a run that skipped comparisons all clear", () => {
    wrap(<DataChecksRow />);
    const skipped = {
      ...report(0),
      abstentions: [{ rule: "R", scope: "networth", reason: "no_fx_rate" }],
    } as IntegrityReport;
    act(() => setIntegrityReport(skipped));
    expect(screen.getByText("Data checks: no mismatch, 1 skipped")).toBeInTheDocument();
    // An older API that reports no skips: not known to be complete.
    act(() => setIntegrityReport({ ...report(0), abstentions: undefined }));
    expect(screen.getByText(P.checksNoMismatch)).toBeInTheDocument();
    expect(screen.queryByText(P.checksClear)).toBeNull();
  });
});

describe("SettingsPhoneMenu", () => {
  const values = {
    displayCurrency: "EUR",
    investing: "Germany · Purchase price · 2 benchmarks",
    assistant: "3 access tokens · Conversations kept",
  };

  it("lists the login, Accounts, the sections and their values", () => {
    wrap(
      <SettingsPhoneMenu
        identity={{ name: "Sample Investor", email: "investor@example.com" }}
        accounts={{ counts: "2 people · 7 depots", attention: "2 need attention" }}
        server={null}
        values={values}
        version={<span>v1</span>}
      />,
    );
    expect(screen.getByText("Sample Investor")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: S.signOut })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Accounts/ })).toHaveAttribute(
      "href",
      "/accounts?from=settings",
    );
    expect(screen.getByText("2 people · 7 depots · 2 need attention")).toBeInTheDocument();
    expect(screen.getByText(/^EUR.·.English.·.Dark$/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Investing/ })).toHaveAttribute(
      "href",
      "/settings/investing",
    );
    // No Server tile for a non-admin.
    expect(screen.queryByText(P.serverTitle)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: S.signOut }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("ends with the sections, Admin, Sign out and the version, in that order", () => {
    wrap(
      <SettingsPhoneMenu
        identity={{ name: "Sample Investor", email: "investor@example.com" }}
        accounts={{ counts: "1 person · 1 depot", attention: null }}
        server={{ line: "All jobs on time", alert: false }}
        values={values}
        version={<a href="https://example.com">v1</a>}
      />,
    );
    const order = [
      screen.getByRole("link", { name: /Maintenance/ }),
      screen.getByRole("link", { name: /Admin/ }),
      screen.getByRole("button", { name: S.signOut }),
      screen.getByRole("link", { name: "v1" }),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
    expect(screen.getByRole("link", { name: /Admin/ })).toHaveAttribute("href", "/admin");
  });

  it("adds the Server tile for admins and the failed checks to Maintenance", () => {
    setIntegrityReport(report(1));
    wrap(
      <SettingsPhoneMenu
        identity={null}
        accounts={{ counts: "1 person · 1 depot", attention: null }}
        server={{ line: "1 job failed", alert: true }}
        values={values}
        version={null}
      />,
    );
    expect(screen.getByRole("link", { name: /Server/ })).toHaveAttribute("href", "/admin");
    expect(screen.getByText("1 job failed")).toBeInTheDocument();
    expect(screen.getByText("Data checks: 1 failed")).toBeInTheDocument();
  });
});

describe("the stored data-check result", () => {
  const ui = (seed: IntegrityReport | null) => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <IntegritySeed report={seed}>
        <DataChecksRow />
        <SettingsPhoneMenu
          identity={null}
          accounts={{ counts: "1 person", attention: null }}
          server={null}
          values={{ displayCurrency: "EUR", investing: "", assistant: "" }}
          version={null}
        />
      </IntegritySeed>
    </NextIntlClientProvider>
  );
  const tile = () => document.querySelector('a[href="/settings/maintenance"]')!;

  it("shows on arrival in the side row and the phone tile", () => {
    render(ui(report(2)));
    expect(screen.getAllByText("Data checks: 2 failed")).toHaveLength(2);
    expect(screen.getByText("Checked Jun 30, 2026")).toBeInTheDocument();
    expect(tile().querySelector(".lucide-triangle-alert")).not.toBeNull();
  });

  it("says not run yet, and claims no all-clear, when there is none", () => {
    render(ui(null));
    // The side row says so; the phone tile carries a status only when something failed.
    expect(screen.getByText(P.checksNotRun)).toBeInTheDocument();
    expect(tile()).not.toHaveTextContent("Data checks");
    expect(screen.queryByText(P.checksClear)).toBeNull();
    expect(screen.queryByText(P.checksNoMismatch)).toBeNull();
    expect(tile().querySelector(".lucide-triangle-alert")).toBeNull();
  });

  it("is in the server HTML and hydrates without a mismatch", async () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(ui(report(2)));
    expect(container.textContent).toContain("Data checks: 2 failed");
    expect(container.textContent).not.toContain(P.checksNotRun);
    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(container, ui(report(2)), { onRecoverableError }),
    );
    expect(onRecoverableError).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it("keeps the newer of the stored result and this session's run", () => {
    render(ui(report(2)));
    act(() => setIntegrityReport({ ...report(1), checkedAt: "2026-06-29T12:00:00.000Z" }));
    expect(screen.getAllByText("Data checks: 2 failed")).toHaveLength(2);
    act(() => setIntegrityReport({ ...report(0), checkedAt: "2026-07-01T12:00:00.000Z" }));
    expect(screen.getByText(P.checksClear)).toBeInTheDocument();
  });
});

describe("late jobs", () => {
  // Nothing failed or unmapped: one daily job that has not run since yesterday.
  const status = serverStatus(
    {
      schedulerAvailable: true,
      jobs: [
        {
          name: "j",
          label: "J",
          description: "",
          cron: "0 6 * * *",
          lastRunAt: "2026-06-29T06:00:30.000Z",
          lastStatus: "completed",
        },
      ],
    },
    0,
    new Date("2026-06-30T12:00:00.000Z"),
  );
  const alert = serverNeedsAttention(status);

  it("marks the Admin pill", () => {
    wrap(
      <SettingsView active={null} sections={sections} menu={null} admin={{ alert }} side={side} />,
    );
    expect(
      screen.getByRole("link", {
        name: `${messages.SettingsFrame.adminPill}, ${P.needsAttention}`,
      }),
    ).toBeInTheDocument();
  });

  it("marks the phone Admin tile", () => {
    wrap(
      <SettingsPhoneMenu
        identity={null}
        accounts={{ counts: "1 person · 1 depot", attention: null }}
        server={{ line: "1 job late", alert }}
        values={{ displayCurrency: "EUR", investing: "i", assistant: "a" }}
        version={null}
      />,
    );
    // The alert mark is the icon beside the status line (the chevron is the other one).
    expect(
      screen.getByText("1 job late").parentElement!.querySelector(".lucide-triangle-alert"),
    ).not.toBeNull();
  });
});
