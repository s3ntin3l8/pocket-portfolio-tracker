import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import type { AdminAuditEntry } from "@portfolio/api-client";
import { renderIntl, WithFmt } from "./admin-test-utils";

const client = vi.hoisted(() => ({ getAdminAuditLog: vi.fn() }));
vi.mock("@/lib/server-api/_shared", () => ({ getServerApi: vi.fn(async () => client) }));

import { loadAdminPage } from "@/lib/server-api/admin";
import { AuditSection } from "../src/components/admin/audit-section";

const entry = (over: Partial<AdminAuditEntry>): AdminAuditEntry => ({
  id: "a1",
  actorSub: "sub-1",
  actorEmail: "admin@example.com",
  action: "trigger_job",
  target: "scrape-antam",
  meta: null,
  at: "2026-12-05T14:30:00.000Z",
  ...over,
});

/** The section as the audit sub-page renders it: loaded through the (mocked) API client. */
async function renderSection() {
  const { audit } = await loadAdminPage("audit");
  if (audit.status !== "ok") throw new Error("audit log not loaded");
  return renderIntl(<WithFmt>{(fmt) => <AuditSection entries={audit.data} fmt={fmt} />}</WithFmt>);
}

beforeEach(() => {
  client.getAdminAuditLog.mockReset();
});

describe("AuditSection", () => {
  it("lists time, actor (else the raw sub), action and target in the order received", async () => {
    client.getAdminAuditLog.mockResolvedValue([
      entry({}),
      entry({
        id: "a2",
        actorSub: "deleted|sub",
        actorEmail: null,
        action: "create_user",
        target: "user-2",
        at: "2025-11-01T08:00:00.000Z",
      }),
    ]);
    await renderSection();
    const rows = screen.getAllByRole("listitem").map((r) => r.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/Dec 5, 2026, 14:30.*admin@example\.com.*trigger_job.*scrape-antam/);
    expect(rows[1]).toMatch(/Nov 1, 2025, 08:00.*deleted\|sub.*create_user.*user-2/);
    expect(screen.getByText("Shows the latest 100 entries. Times are UTC.")).toBeInTheDocument();
    // No meta, no disclosure.
    expect(screen.queryByText("Details")).not.toBeInTheDocument();
  });

  it("shows meta and target as text behind a disclosure, never as HTML", async () => {
    client.getAdminAuditLog.mockResolvedValue([
      entry({ target: "<b>t</b>", meta: { note: "<img src=x>" } }),
      entry({ id: "a2", meta: {} }),
    ]);
    const { container } = await renderSection();
    expect(container.querySelector("img, b")).toBeNull();
    expect(screen.getByText("<b>t</b>", { exact: false })).toBeInTheDocument();
    expect(screen.getAllByText("Details")).toHaveLength(1);
    expect(container.querySelector("details")).not.toHaveAttribute("open");
    expect(container.querySelector("pre")).toHaveTextContent('"note": "<img src=x>"');
  });

  it("names each disclosure after its entry", async () => {
    client.getAdminAuditLog.mockResolvedValue([
      entry({ meta: { force: true } }),
      entry({ id: "a2", action: "create_user", target: "user-2", meta: { isAdmin: false } }),
    ]);
    const { container } = await renderSection();
    const [first, second] = container.querySelectorAll("summary");
    expect(first).toHaveAccessibleName("Details: trigger_job, scrape-antam, Dec 5, 2026, 14:30");
    expect(second).toHaveAccessibleName("Details: create_user, user-2, Dec 5, 2026, 14:30");
  });

  it("shows the empty state for no entries", async () => {
    client.getAdminAuditLog.mockResolvedValue([]);
    await renderSection();
    expect(screen.getByText("No admin actions recorded yet.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});
