import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type {
  AdminJob,
  AdminJobRunsResponse,
  AdminJobTimeline,
  AdminProvider,
} from "@portfolio/api-client";
import type { AdminPageData } from "../src/lib/server-api/admin";
import { jobHealth } from "../src/lib/admin-jobs-health";
import { makeToast, NOW, renderIntl, WithFmt } from "./admin-test-utils";

const toast = vi.hoisted(() => ({ current: null as null | ReturnType<typeof makeToast> }));
vi.mock("@/components/ui/save-toast", async (orig) => ({
  ...(await orig<typeof import("../src/components/ui/save-toast")>()),
  useSaveToast: () => toast.current,
}));

const api = vi.hoisted(() => ({
  client: {
    getAdminJobs: vi.fn(),
    triggerAdminJob: vi.fn(),
    getAdminJobRuns: vi.fn(),
  } as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock("@/lib/api", () => ({ useApiClient: () => api.client }));

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("@/i18n/navigation", async (orig) => ({
  ...(await orig<typeof import("./stubs/i18n-navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: router.replace, back: vi.fn() }),
}));

vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { AdminView } from "../src/components/admin/admin-view";
import { AttentionStrip } from "../src/components/admin/attention-strip";
import { JobsTable, JobsTimeline } from "../src/components/admin/jobs";
import { POLL_INTERVAL_MS, type JobRuns } from "../src/components/admin/use-job-runs";

function job(over: Partial<AdminJob> & Pick<AdminJob, "name" | "label">): AdminJob {
  return {
    description: `${over.label} description`,
    cron: "0 3 * * *",
    lastRunAt: "2026-12-06T03:00:30Z",
    lastStatus: "completed",
    inProgress: 0,
    ...over,
  };
}

const JOBS: AdminJob[] = [
  job({ name: "gc-staged-receipts", label: "Receipt GC", lastStatus: "failed" }),
  job({
    name: "scrape-antam",
    label: "Gold buyback scrape",
    cron: "0 */4 * * *",
    lastRunAt: "2026-12-06T08:00:40Z",
  }),
  job({
    name: "backfill-stale-history",
    label: "Backfill stale history",
    cron: "0 5 * * *",
    lastRunAt: "2026-12-06T05:01:00Z",
    supportsForce: true,
    inProgress: 1,
    fanOutRemaining: 3,
  }),
  job({
    name: "refresh-prices",
    label: "Price refresh",
    cron: "*/5 * * * *",
    lastRunAt: "2026-12-06T16:00:10Z",
  }),
  job({
    name: "daily-snapshot",
    label: "Daily snapshot",
    cron: "0 22 * * *",
    lastRunAt: "2026-12-05T22:00:20Z",
  }),
  job({
    name: "refresh-dividends",
    label: "Dividend refresh",
    cron: "0 6 * * 1",
    lastRunAt: "2026-11-30T06:00:20Z",
  }),
];

const PROVIDERS: AdminProvider[] = [
  {
    id: "eodhd",
    label: "EODHD",
    configured: true,
    enabled: true,
    priority: 1,
    usage: { source: "provider", window: "day", used: 20, limit: 20 },
    pausedUntil: "2026-12-07T00:00:00Z",
    hasKey: false,
    keyHint: null,
    hasUrl: false,
    keySource: "env",
  },
];

function data(over: Partial<AdminPageData> = {}): AdminPageData {
  return {
    now: NOW.toISOString(),
    jobs: { status: "ok", data: { schedulerAvailable: true, jobs: JOBS } },
    unmapped: [
      {
        userId: "u1",
        email: "investor@example.com",
        types: [
          {
            code: "unmapped",
            eventType: "NEW_EVENT",
            message: "m",
            count: 2,
            lastSeen: "2026-12-01",
            sample: {},
          },
        ],
      },
    ] as unknown as AdminPageData["unmapped"],
    providers: { status: "ok", data: { providers: PROVIDERS, encryptionEnabled: true } },
    ai: { status: "unavailable" },
    importStrategy: { status: "unavailable" },
    stats: { status: "unavailable" },
    storage: { status: "unavailable" },
    users: { status: "unavailable" },
    audit: { status: "unavailable" },
    ...over,
  };
}

function timeline(over: Partial<AdminJobTimeline> & { name: string }): AdminJobTimeline {
  return {
    label: over.name,
    cron: "0 3 * * *",
    timezone: "UTC",
    nextRunAt: null,
    missedJudgedFrom: null,
    runs: [],
    runsTruncated: false,
    hourly: [],
    missed: [],
    late: false,
    lateSince: null,
    upcoming: [],
    ...over,
  };
}

function runsResponse(): AdminJobRunsResponse {
  const run = {
    startedAt: null,
    finishedAt: null,
    error: null,
    status: "completed" as const,
    trigger: "scheduled" as const,
  };
  return {
    schedulerAvailable: true,
    window: { from: "2026-12-04T16:02:00Z", to: "2026-12-07T16:02:00Z" },
    now: NOW.toISOString(),
    jobs: [
      timeline({
        name: "gc-staged-receipts",
        runs: [
          {
            ...run,
            id: "2",
            createdAt: "2026-12-06T03:00:00Z",
            status: "failed",
            trigger: "manual",
            error: "connect ECONNREFUSED <b>db</b>",
          },
          { ...run, id: "1", createdAt: "2026-12-05T03:00:00Z" },
        ],
        runsTruncated: true,
        hourly: [
          { hour: "2026-12-04T17:00:00Z", count: 12, failed: 1 },
          { hour: "2026-12-04T18:00:00Z", count: 3, failed: 0 },
        ],
        missed: [{ from: "2026-12-06T12:00:00Z", to: "2026-12-06T12:00:00Z", count: 1 }],
        late: true,
        lateSince: "2026-12-06T12:00:00Z",
        upcoming: ["2026-12-07T03:00:00Z"],
      }),
    ],
  };
}

const health = JOBS.map((j) => jobHealth(j, NOW));

/** Pin `useMediaQuery("(min-width: 760px)")` to the desktop (true) or phone (false) layout. */
function mockWide(wide: boolean) {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: wide && /min-width:\s*760px/.test(query),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

function runs(over: Partial<JobRuns> = {}): JobRuns {
  const history = { data: null, error: null, open: vi.fn(), reload: vi.fn() };
  return {
    jobs: JOBS,
    pending: {},
    busy: {},
    failed: {},
    run: vi.fn(async () => true),
    history,
    ...over,
  };
}

beforeEach(() => {
  toast.current = makeToast();
  api.client.getAdminJobs = vi.fn(async () => ({ schedulerAvailable: true, jobs: JOBS }));
  api.client.triggerAdminJob = vi.fn(async () => ({ queued: true }));
  api.client.getAdminJobRuns = vi.fn(async () => runsResponse());
  router.replace.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("JobsTable", () => {
  it("groups attention, running and scheduled; on-time jobs collapse to one row from 760px", () => {
    const restore = mockWide(true);
    try {
      renderIntl(
        <WithFmt>
          {(fmt) => <JobsTable health={health} runs={runs()} fmt={fmt} schedulerAvailable />}
        </WithFmt>,
      );
      const rows = screen.getAllByRole("listitem");
      const text = rows.map((r) => r.textContent ?? "");
      expect(text[0]).toMatch(/^Needs attention\s*2/);
      expect(text[1]).toMatch(/^Receipt GC/);
      expect(text[1]).toMatch(/Deletes data/);
      expect(text[1]).toMatch(/Failed/);
      expect(text[2]).toMatch(/^Gold buyback scrape/);
      // 12:00 is missed; 16:00 is still inside the grace period at 16:02.
      expect(text[2]).toMatch(/Late · 1 run missed/);
      expect(text[3]).toMatch(/^Running\s*1/);
      expect(text[4]).toMatch(/In progress · 3 portfolios remaining/);
      expect(screen.getByText("3 scheduled, all on time")).toBeInTheDocument();
      expect(screen.getByText(/next: Price refresh 16:05/)).toBeInTheDocument();
      // Collapsed scheduled rows are unmounted, not merely hidden.
      expect(screen.queryByText("Mondays")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Show all" }));
      expect(screen.getByText("Mondays")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Show fewer" })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
    } finally {
      restore();
    }
  });

  it("keeps the scheduled group in the shared collapsible, instant under reduced motion", () => {
    const restore = mockWide(true);
    try {
      renderIntl(
        <WithFmt>
          {(fmt) => <JobsTable health={health} runs={runs()} fmt={fmt} schedulerAvailable />}
        </WithFmt>,
      );
      expect(screen.queryByRole("button", { name: "Show fewer" })).toBeNull();
      expect(screen.queryByText("Mondays")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Show all" }));
      const fewer = screen.getByRole("button", { name: "Show fewer" });
      const root = fewer.closest<HTMLElement>(".collapsible")!;
      expect(root).toHaveAttribute("data-open", "true");
      expect(root).not.toHaveAttribute("hidden");
      expect(within(root).getByText("Scheduled")).toBeInTheDocument();
      expect(within(root).getByText("Mondays")).toBeInTheDocument();

      vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
      document.documentElement.style.setProperty("--transition-collapsible", "none");
      try {
        fireEvent.click(fewer);
        expect(root).toHaveAttribute("hidden");
        expect(root).toHaveAttribute("data-open", "false");
        expect(screen.queryByRole("button", { name: "Show fewer" })).toBeNull();
        expect(screen.queryByText("Mondays")).toBeNull();
        expect(screen.getByRole("button", { name: "Show all" })).toBeInTheDocument();
      } finally {
        vi.unstubAllGlobals();
        document.documentElement.style.removeProperty("--transition-collapsible");
      }
    } finally {
      restore();
    }
  });

  it("on a phone lists every scheduled job without a Show all disclosure", () => {
    const restore = mockWide(false);
    try {
      renderIntl(
        <WithFmt>
          {(fmt) => <JobsTable health={health} runs={runs()} fmt={fmt} schedulerAvailable />}
        </WithFmt>,
      );
      expect(screen.queryByRole("button", { name: "Show fewer" })).toBeNull();
      expect(screen.getByText("Mondays")).toBeInTheDocument();
      // The Show all summary is desktop-only (hidden below 760px) and its aria-controls
      // resolves to the always-mounted phone list, not a Collapsible.
      const controls = document.getElementById(
        screen.getByRole("button", { name: "Show all" }).getAttribute("aria-controls")!,
      );
      expect(controls?.tagName).toBe("UL");
      expect(controls).not.toHaveClass("collapsible");
    } finally {
      restore();
    }
  });

  it("Run now queues the job, keeps the inline Queued and shows the toast", async () => {
    const run = vi.fn(async () => true);
    renderIntl(
      <WithFmt>
        {(fmt) => <JobsTable health={health} runs={runs({ run })} fmt={fmt} schedulerAvailable />}
      </WithFmt>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Run now: Receipt GC" }));
    await waitFor(() => expect(run).toHaveBeenCalledWith("gc-staged-receipts", false));
    expect(toast.current!.done).toHaveBeenCalledWith("Receipt GC queued");
    // A running job cannot be started again; Force is offered where the job supports it.
    expect(screen.getByRole("button", { name: "Run now: Backfill stale history" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Force re-run: Backfill stale history" }),
    ).toBeDisabled();
  });

  it("shows the queued state and nothing can run without the scheduler", () => {
    renderIntl(
      <WithFmt>
        {(fmt) => (
          <JobsTable
            health={health}
            runs={runs({
              pending: { "refresh-prices": { priorLastRunAt: null } },
              failed: { "daily-snapshot": true },
            })}
            fmt={fmt}
            schedulerAvailable={false}
          />
        )}
      </WithFmt>,
    );
    expect(screen.getByText("3 scheduled · none can run")).toBeInTheDocument();
    // The queued and failed scheduled jobs are inside the Collapsible panel: open it to see them.
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(screen.getAllByText("Queued ✓").length).toBeGreaterThan(0);
    expect(screen.getByText("Could not queue job. Is the scheduler running?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run now: Receipt GC" })).toBeDisabled();
  });
});

describe("run history", () => {
  const toggle = () => screen.getByRole("button", { name: "Run history: Receipt GC" });
  const renderView = () =>
    renderIntl(<AdminView data={data()} meId="u1" meIsAdmin localAuth={false} />);

  it("loads on first open only and lists runs, errors, missed slots, lateness and next runs", async () => {
    renderView();
    expect(api.client.getAdminJobRuns).not.toHaveBeenCalled();
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Loading run history…")).toBeInTheDocument();
    const row = within(toggle().closest("li")!);
    await waitFor(() => expect(row.getByText("Failed", { selector: "span" })).toBeInTheDocument());
    expect(row.getByText("Completed")).toBeInTheDocument();
    expect(row.getByText("Manual")).toBeInTheDocument();
    // Plain text: markup in a message is shown, not rendered.
    expect(row.getByText("connect ECONNREFUSED <b>db</b>")).toBeInTheDocument();
    expect(row.getByText("1 run missed at 12:00")).toBeInTheDocument();
    expect(row.getByText("Late since 12:00")).toBeInTheDocument();
    expect(row.getByText("tomorrow 03:00")).toBeInTheDocument();
    expect(
      row.getByText("15 more runs in this window are not listed (1 failed)."),
    ).toBeInTheDocument();
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    expect(api.client.getAdminJobRuns).toHaveBeenCalledTimes(1);
  });

  it("animates the run history through the shared collapsible, instant under reduced motion", () => {
    renderView();
    const button = toggle();
    const root = document.getElementById(button.getAttribute("aria-controls")!)!;
    expect(root).toHaveClass("collapsible");
    expect(root).toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "false");
    expect(screen.queryByText("Loading run history…")).toBeNull();

    fireEvent.click(button);
    expect(root).not.toHaveAttribute("hidden");
    expect(root).toHaveAttribute("data-open", "true");
    expect(screen.getByText("Loading run history…")).toBeInTheDocument();

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    document.documentElement.style.setProperty("--transition-collapsible", "none");
    try {
      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-expanded", "false");
      expect(root).toHaveAttribute("hidden");
      expect(root).toHaveAttribute("data-open", "false");
      expect(screen.queryByText("Loading run history…")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.style.removeProperty("--transition-collapsible");
    }
  });

  it("shows the error state, and retry calls again", async () => {
    api.client.getAdminJobRuns = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue(runsResponse());
    renderView();
    fireEvent.click(toggle());
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Manual")).toBeInTheDocument();
    expect(api.client.getAdminJobRuns).toHaveBeenCalledTimes(2);
  });

  it("reloads after a run started here finishes, and stays open as the job moves groups", async () => {
    vi.useFakeTimers();
    const restore = mockWide(true);
    try {
      api.client.getAdminJobs = vi.fn(async () => ({
        schedulerAvailable: true,
        jobs: JOBS.map((j) =>
          j.name === "gc-staged-receipts"
            ? { ...j, lastRunAt: "2026-12-06T16:02:10Z", lastStatus: "completed" as const }
            : j,
        ),
      }));
      renderView();
      await act(async () => void fireEvent.click(toggle()));
      await act(async () => {
        fireEvent.click(screen.getAllByRole("button", { name: "Run now: Receipt GC" }).at(-1)!);
      });
      expect(api.client.getAdminJobRuns).toHaveBeenCalledTimes(1);
      await act(() => vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS));
      expect(api.client.getAdminJobRuns).toHaveBeenCalledTimes(2);
      expect(toggle()).toHaveAttribute("aria-expanded", "true");
      // The job moved into the Scheduled group, whose Collapsible opened with its history.
      expect(toggle().closest(".collapsible")).not.toBeNull();
      expect(toggle().closest("li")).not.toBeNull();
      // Collapsing the group closes its histories and unmounts the scheduled rows.
      fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
      expect(screen.queryByRole("button", { name: "Run history: Receipt GC" })).toBeNull();
      expect(screen.queryByText("Mondays")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Show all" }));
      expect(toggle()).toHaveAttribute("aria-expanded", "false");
      expect(api.client.getAdminJobRuns).toHaveBeenCalledTimes(2);
    } finally {
      restore();
    }
  });
});

describe("JobsTimeline", () => {
  it("draws one lane per job with its last run, next run, missed span and state", () => {
    renderIntl(
      <WithFmt>
        {(fmt) => <JobsTimeline health={health} now={NOW} fmt={fmt} schedulerAvailable />}
      </WithFmt>,
    );
    const list = screen.getByRole("list", { name: /from yesterday 16:02 to tomorrow 04:02/ });
    const lanes = within(list).getAllByRole("listitem");
    expect(lanes).toHaveLength(JOBS.length);
    expect(lanes[0]).toHaveTextContent("Failed 03:00");
    expect(lanes[1]).toHaveTextContent("Late since 12:00");
    expect(lanes[1]!.querySelector('[data-mark="missed"]')).not.toBeNull();
    expect(lanes[2]).toHaveTextContent("Running · 3 left");
    const dense = lanes.find((l) => l.textContent?.startsWith("Price refresh"))!;
    expect(dense.querySelector('[data-mark="dense"]')).not.toBeNull();
    const weekly = lanes.find((l) => l.textContent?.startsWith("Dividend refresh"))!;
    expect(weekly).toHaveTextContent("‹ 6 d ago");
    expect(weekly).toHaveTextContent("next tomorrow 06:00");
    expect(screen.getByText("Now")).toBeInTheDocument();
  });
});

describe("AttentionStrip", () => {
  it("lists failed and late jobs, unmapped events, paused providers, and the scheduler or encryption off", async () => {
    const run = vi.fn(async () => true);
    renderIntl(
      <WithFmt>
        {(fmt) => (
          <AttentionStrip
            health={health}
            runs={runs({ run })}
            fmt={fmt}
            schedulerAvailable={false}
            unmapped={data().unmapped}
            providers={PROVIDERS}
            encryptionEnabled={false}
          />
        )}
      </WithFmt>,
    );
    expect(screen.getByText("Scheduler not running")).toBeInTheDocument();
    expect(screen.getByText("Receipt GC failed")).toBeInTheDocument();
    expect(screen.getByText("Gold buyback scrape is late")).toBeInTheDocument();
    expect(screen.getByText("Missed 12:00 · last ran 08:00")).toBeInTheDocument();
    expect(screen.getByText("1 unmapped Trade Republic event type")).toBeInTheDocument();
    expect(screen.getByText("EODHD paused until tomorrow 00:00 UTC")).toBeInTheDocument();
    expect(
      screen.getByText("Quota used (20 / 20). Requests go to the next provider in the order."),
    ).toBeInTheDocument();
    expect(screen.getByText("Encryption key not set")).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "Order" }).map((a) => a.getAttribute("href")),
    ).toEqual(["#market", "/admin/market"]);
  });

  it("keeps a long debug block inside its card", () => {
    const message = `unmapped event type: ${"SSP_CORPORATE_ACTION_".repeat(5)}`;
    expect(message.length).toBeGreaterThan(80);
    const [user] = data().unmapped;
    const { container } = renderIntl(
      <WithFmt>
        {(fmt) => (
          <AttentionStrip
            health={[]}
            runs={null}
            fmt={fmt}
            schedulerAvailable
            unmapped={[{ ...user!, types: [{ ...user!.types[0]!, message }] }]}
            providers={[]}
            encryptionEnabled
          />
        )}
      </WithFmt>,
    );
    const pre = container.querySelector("pre")!;
    expect(pre.textContent).toContain(message);
    expect(pre).toHaveClass("whitespace-pre-wrap", "break-words", "font-mono");
    // A grid track is as wide as its content unless told otherwise, so every grid above the
    // block needs a shrinkable column.
    for (let el = pre.parentElement; el && el !== container; el = el.parentElement) {
      if (el.classList.contains("grid")) expect(el).toHaveClass("grid-cols-1");
    }
  });

  it("renders nothing when all is well", () => {
    const { container } = renderIntl(
      <WithFmt>
        {(fmt) => (
          <AttentionStrip
            health={[]}
            runs={null}
            fmt={fmt}
            schedulerAvailable
            unmapped={[]}
            providers={[]}
            encryptionEnabled
          />
        )}
      </WithFmt>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("AdminView", () => {
  it("is one page with jump pills, the attention strip, the timeline and a phone menu", async () => {
    renderIntl(<AdminView data={data()} meId="me" meIsAdmin localAuth />);
    const pills = screen.getByRole("navigation", { name: "Jump to a section" });
    expect(
      within(pills)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual([
      "Overview",
      "Jobs",
      "Market data",
      "AI",
      "Storage & database",
      "Users",
      "Audit log",
    ]);
    // A failed job marks the Jobs pill (#1416); the other pills stay plain.
    expect(within(pills).getByRole("link", { name: /^Jobs, \d+ failed$/ })).toBeInTheDocument();
    expect(within(pills).getByRole("link", { name: "Market data" })).not.toHaveAttribute(
      "aria-label",
    );
    expect(screen.getByRole("region", { name: "Background jobs" })).toBeInTheDocument();
    expect(screen.getAllByText("Receipt GC failed").length).toBeGreaterThan(0);
    // The phone menu links every sub-page.
    const menu = screen.getByRole("navigation", { name: "Admin sections" });
    expect(
      within(menu)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual([
      "/admin/jobs",
      "/admin/market",
      "/admin/users",
      "/admin/ai",
      "/admin/storage",
      "/admin/audit",
    ]);
    // A section that could not load says so on its own.
    expect(screen.getAllByText("This section is unavailable right now.").length).toBeGreaterThan(0);
    expect(router.replace).not.toHaveBeenCalled();

    // Run now from the strip goes through the API and polls until the run is done.
    const strip = screen.getByRole("region", { name: "Needs attention" });
    fireEvent.click(within(strip).getAllByRole("button", { name: "Run now" })[0]!);
    await waitFor(() =>
      expect(api.client.triggerAdminJob).toHaveBeenCalledWith("gc-staged-receipts", undefined),
    );
    expect(toast.current!.done).toHaveBeenCalledWith("Receipt GC queued");
  });

  it("a phone sub-page shows only its section, with the way back to the overview", () => {
    renderIntl(<AdminView data={data()} section="jobs" meId="me" meIsAdmin localAuth />);
    expect(screen.getByRole("heading", { name: "Background jobs", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to admin overview" })).toHaveAttribute(
      "href",
      "/admin",
    );
    expect(screen.queryByRole("navigation", { name: "Jump to a section" })).toBeNull();
    expect(screen.getByText(/6 jobs · 1 failed · 1 late · 1 running/)).toBeInTheDocument();
  });

  it("from 760px a sub-page goes to its section on the one page", () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      ...original(q),
      matches: true,
    })) as typeof window.matchMedia;
    try {
      renderIntl(<AdminView data={data()} section="users" meId="me" meIsAdmin localAuth />);
      expect(router.replace).toHaveBeenCalledWith("/admin#users");
    } finally {
      window.matchMedia = original;
    }
  });

  it("reloads the jobs once a minute while idle, so a job left alone never turns late", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderIntl(<AdminView data={data()} section="jobs" meId="me" meIsAdmin localAuth />);
    expect(api.client.getAdminJobs).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_500);
    });
    expect(api.client.getAdminJobs).toHaveBeenCalled();
  });

  it("does not reload jobs on a sub-page that does not show them", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderIntl(
      <AdminView
        data={data({ jobs: { status: "skipped" } })}
        section="users"
        meId="me"
        meIsAdmin
        localAuth
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_500);
    });
    expect(api.client.getAdminJobs).not.toHaveBeenCalled();
  });

  it("goes to the one page when the screen grows past 760px (a rotated tablet)", () => {
    const original = window.matchMedia;
    let listener: (() => void) | null = null;
    const query = {
      matches: false,
      addEventListener: (_: string, l: () => void) => (listener = l),
      removeEventListener: () => {},
    };
    window.matchMedia = (() => query) as unknown as typeof window.matchMedia;
    try {
      renderIntl(<AdminView data={data()} section="ai" meId="me" meIsAdmin localAuth />);
      expect(router.replace).not.toHaveBeenCalled();
      query.matches = true;
      act(() => listener!());
      expect(router.replace).toHaveBeenCalledWith("/admin#ai");
    } finally {
      window.matchMedia = original;
    }
  });

  it("polls a queued job until its run finished", async () => {
    const running = JOBS.map((j) => (j.name === "daily-snapshot" ? { ...j, inProgress: 1 } : j));
    const done = JOBS.map((j) =>
      j.name === "daily-snapshot" ? { ...j, lastRunAt: "2026-12-06T16:03:00Z" } : j,
    );
    api.client.getAdminJobs = vi
      .fn()
      .mockResolvedValueOnce({ schedulerAvailable: true, jobs: running })
      .mockResolvedValue({ schedulerAvailable: true, jobs: done });
    const restore = mockWide(false);
    try {
      renderIntl(<AdminView data={data()} section="jobs" meId="me" meIsAdmin localAuth />);
      fireEvent.click(screen.getByRole("button", { name: "Run now: Daily snapshot" }));
      await waitFor(() => expect(api.client.triggerAdminJob).toHaveBeenCalled());
      expect(await screen.findAllByText("Queued ✓")).not.toHaveLength(0);
      await waitFor(() => expect(screen.getAllByText("In progress").length).toBeGreaterThan(0), {
        timeout: 6_000,
      });
      await waitFor(() => expect(screen.queryByText("Queued ✓")).toBeNull(), { timeout: 6_000 });
      expect(screen.getByRole("button", { name: "Run now: Daily snapshot" })).toBeEnabled();
    } finally {
      restore();
    }
  });

  it("skips the client minute tick when nowPinned is true", async () => {
    vi.useFakeTimers();
    const start = NOW.getTime();
    let perfNow = 0;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => perfNow);
    try {
      const { unmount } = renderIntl(
        <AdminView data={data({ nowPinned: true })} meId="me" meIsAdmin localAuth />,
      );
      const timeline = () => screen.getByRole("list", { name: /Last and next run of each job/ });
      const initialLabel = timeline().getAttribute("aria-label");
      expect(initialLabel).toBeTruthy();

      await act(async () => {
        perfNow = 120_000;
        vi.setSystemTime(start + 120_000);
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(timeline().getAttribute("aria-label")).toBe(initialLabel);

      unmount();
      renderIntl(<AdminView data={data({ nowPinned: false })} meId="me" meIsAdmin localAuth />);
      await act(async () => {
        perfNow = 240_000;
        vi.setSystemTime(start + 240_000);
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(timeline().getAttribute("aria-label")).not.toBe(initialLabel);
    } finally {
      perfSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});
