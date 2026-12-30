"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Cloud, Home, LoaderCircle } from "lucide-react";
import type { AdminAiResponse, ApiClient, ImportStrategy } from "@portfolio/api-client";
import { BentoBox } from "@/components/holdings/bento-box";
import { PageHeader } from "@/components/page-header";
import { JumpPills } from "@/components/settings-frame/jump-pills";
import { SettingsFrame, SettingsSection } from "@/components/settings-frame/settings-frame";
import { MenuTile, SettingsMenu } from "@/components/settings-frame/settings-menu";
import { useRouter } from "@/i18n/navigation";
import { useApiClient } from "@/lib/api";
import { jobHealth, jobsAlert, summarizeJobs, type JobHealth } from "@/lib/admin-jobs-health";
import type { AdminPageData, AdminSection } from "@/lib/server-api/admin";
import { cn } from "@/lib/utils";
import { AiSection, EFFORT_LABEL } from "./ai-section";
import { AttentionStrip } from "./attention-strip";
import { AuditSection } from "./audit-section";
import { useAdminFormat, type AdminFormat } from "./format";
import { JobsTable, JobsTimeline, jobsSummaryText } from "./jobs";
import { MarketSection, marketCounts } from "./market-section";
import { diskSplit, StorageSection, Unavailable } from "./storage-section";
import { useJobRuns } from "./use-job-runs";
import { usersSummary, UsersSection } from "./users-section";

/** The phone sub-pages (and the desktop sections they jump to). */
const SECTION_TITLE = {
  jobs: "timelineTitle",
  market: "marketTitle",
  ai: "aiTitle",
  storage: "storageTitle",
  users: "usersTitle",
  audit: "auditTitle",
} as const;
const SECTION_HINT = {
  jobs: "jobsPhoneHint",
  market: "marketPhoneHint",
  ai: "aiPhoneHint",
  storage: "storagePhoneHint",
  users: "usersPhoneHint",
  audit: "auditPhoneHint",
} as const;

/**
 * The page's "now": the server's, moved on by the time elapsed in the browser (a monotonic
 * clock), once a minute. Never the browser's wall clock, so a client whose clock is off still
 * judges jobs and places the timeline marks against the server's time.
 */
function useNow(serverNow: string, pinned = false) {
  const [now, setNow] = React.useState(() => new Date(serverNow));
  React.useEffect(() => {
    if (pinned) return;
    const base = new Date(serverNow).getTime();
    const start = performance.now();
    const id = setInterval(() => setNow(new Date(base + (performance.now() - start))), 60_000);
    return () => clearInterval(id);
  }, [serverNow, pinned]);
  return now;
}

/**
 * A phone sub-page shown at 760px or wider (a shared link, a rotated tablet) belongs on the one
 * scrolling page: go there, landing on its section. Checked on arrival and on every change of
 * the breakpoint.
 */
function useWideToOverview(section: AdminSection | undefined) {
  const router = useRouter();
  React.useEffect(() => {
    if (!section) return;
    const query = window.matchMedia("(min-width: 760px)");
    const go = () => {
      if (query.matches) router.replace(`/admin#${section}`);
    };
    go();
    query.addEventListener?.("change", go);
    return () => query.removeEventListener?.("change", go);
  }, [router, section]);
}

/** The jobs half of the page: one list (with Run now and its polling) for every view of it. */
function useJobsView(data: AdminPageData, client: ApiClient, now: Date) {
  const initial = data.jobs.status === "ok" ? data.jobs.data.jobs : [];
  // Only where the jobs are shown (the overview and the jobs sub-page) does the list reload.
  const runs = useJobRuns(client, initial, data.jobs.status === "ok");
  const health = React.useMemo(() => runs.jobs.map((j) => jobHealth(j, now)), [runs.jobs, now]);
  const ok = data.jobs.status === "ok";
  return {
    ok,
    schedulerAvailable: ok && data.jobs.status === "ok" ? data.jobs.data.schedulerAvailable : false,
    runs,
    health: ok ? health : null,
  };
}

function JobsBox({
  health,
  runs,
  fmt,
  schedulerAvailable,
}: {
  health: JobHealth[];
  runs: ReturnType<typeof useJobRuns>;
  fmt: AdminFormat;
  schedulerAvailable: boolean;
}) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const summary = summarizeJobs(health);
  return (
    <BentoBox title={t("jobsTitle")} wrapTitle>
      <p className="-mt-2 text-body text-muted-foreground">
        {jobsSummaryText(t, summary, schedulerAvailable)} · {t("jobsServerTime")}
      </p>
      {!schedulerAvailable && (
        // Desktop has this in the attention strip above; the phone sub-page has no strip.
        <p role="status" className="rounded-tile bg-muted px-3 py-2 text-body-sm tab:hidden">
          <span className="font-semibold">{t("attentionSchedulerOff")}</span> ·{" "}
          {t("jobsSchedulerOffBody")}
        </p>
      )}
      {health.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">{ta("schedulerUnavailable")}</p>
      ) : (
        <JobsTable health={health} runs={runs} fmt={fmt} schedulerAvailable={schedulerAvailable} />
      )}
    </BentoBox>
  );
}

/** The phone overview's Jobs tile: one cell per job, the running one, and what runs next. */
function JobsTileValue({
  health,
  fmt,
  schedulerAvailable,
}: {
  health: JobHealth[];
  fmt: AdminFormat;
  schedulerAvailable: boolean;
}) {
  const t = useTranslations("AdminView");
  const summary = summarizeJobs(health);
  const running = health.filter((h) => h.state === "running");
  return (
    <span className="grid gap-2">
      <span className="text-body">{jobsSummaryText(t, summary, schedulerAvailable)}</span>
      <span aria-hidden className="grid grid-cols-12 gap-1">
        {health.map((h) => (
          <span
            key={h.job.name}
            className={cn(
              "h-4 rounded-xs",
              h.state === "failed" && "bg-background shadow-[inset_0_0_0_1.5px_var(--foreground)]",
              h.state === "late" &&
                "bg-[repeating-linear-gradient(135deg,var(--muted-foreground)_0_1px,transparent_1px_4px)] shadow-[inset_0_0_0_1px_var(--line-strong)]",
              h.state === "running" && "bg-muted-foreground",
              !["failed", "late", "running"].includes(h.state) && "bg-muted",
            )}
          />
        ))}
      </span>
      {running.map((h) => (
        <span key={h.job.name} className="grid border-t border-line pt-2">
          <span className="text-body font-semibold">{fmt.jobLabel(h.job)}</span>
          <span className="inline-flex items-center gap-1.5 text-body-sm text-muted-foreground">
            <LoaderCircle className="size-3.5" aria-hidden />
            {t("timelineRunningPlain")}
            {h.job.fanOutRemaining ? ` · ${h.job.fanOutRemaining}` : ""}
          </span>
        </span>
      ))}
      {schedulerAvailable && (
        <span className="text-body-sm text-muted-foreground">
          {t("tileJobsOnTime", { count: summary.scheduled })}
          {summary.nextUp?.next &&
            ` · ${t("jobsNextUp", { job: fmt.jobLabel(summary.nextUp.job), time: fmt.when(summary.nextUp.next) })}`}
        </span>
      )}
    </span>
  );
}

function AiTaskSummary({
  ai,
  task,
  strategy,
}: {
  ai: AdminAiResponse;
  task: "vision" | "chat";
  strategy: ImportStrategy | null;
}) {
  const t = useTranslations("AdminView");
  const ta = useTranslations("Admin");
  const setting = ai.tasks.find((s) => s.task === task);
  const c = ai.connections.find((x) => x.id === setting?.provider);
  const detail = [
    setting?.model,
    task === "vision" && strategy
      ? strategy === "parser_first"
        ? t("aiTileParserFirst")
        : t("aiTileVisionOnly")
      : null,
    task === "chat" && setting?.effort
      ? t("aiTileEffort", {
          effort: ta(
            EFFORT_LABEL[setting.effort as keyof typeof EFFORT_LABEL] ?? "aiEffortDefault",
          ).toLowerCase(),
        })
      : null,
  ].filter(Boolean);
  return (
    <span className="grid gap-0.5 border-t border-line pt-2">
      <span className="text-body-sm text-muted-foreground">
        {task === "vision" ? t("aiTileReads") : t("aiTileAnswers")}
      </span>
      <span className="text-body font-semibold">{c?.label ?? ta("aiProviderOff")}</span>
      {detail.length > 0 && (
        <span className="text-body-sm text-muted-foreground">{detail.join(" · ")}</span>
      )}
      {c && (
        <span className="inline-flex items-center gap-1.5 text-body-sm text-muted-foreground">
          {c.local ? (
            <Home className="size-3.5" aria-hidden />
          ) : (
            <Cloud className="size-3.5" aria-hidden />
          )}
          {c.local
            ? t("aiTileLocal")
            : task === "vision"
              ? t("aiTileFilesTo", { provider: c.label })
              : t("aiTileFiguresTo", { provider: c.label })}
        </span>
      )}
    </span>
  );
}

/** Below 760px: the overview is a menu of glanceable boxes, each opening its sub-page. */
function PhoneMenu({
  data,
  jobs,
  fmt,
  now,
}: {
  data: AdminPageData;
  jobs: ReturnType<typeof useJobsView>;
  fmt: AdminFormat;
  now: Date;
}) {
  const t = useTranslations("AdminView");
  const unavailable = t("unavailable");
  const failedOrLate =
    jobs.health?.filter((h) => h.state === "failed" || h.state === "late").length ?? 0;
  const jobsValue = jobs.health && (
    <JobsTileValue health={jobs.health} fmt={fmt} schedulerAvailable={jobs.schedulerAvailable} />
  );

  const market =
    data.providers.status === "ok" ? marketCounts(data.providers.data.providers, now) : null;
  const users = data.users.status === "ok" ? usersSummary(data.users.data) : null;
  const audit = data.audit.status === "ok" ? data.audit.data : null;
  const latest = audit?.[0];
  const os = data.stats.status === "ok" ? data.stats.data.objectStorage : null;
  const split = os ? diskSplit(os) : null;

  return (
    <SettingsMenu label={t("sectionsMenu")} className="tab:hidden">
      {jobs.health ? (
        failedOrLate > 0 || !jobs.schedulerAvailable ? (
          <MenuTile
            href="/admin/jobs"
            title={t("timelineTitle")}
            value={jobsValue}
            alert
            status={jobs.schedulerAvailable ? t("jobsGroupAttention") : t("attentionSchedulerOff")}
          />
        ) : (
          <MenuTile href="/admin/jobs" title={t("timelineTitle")} value={jobsValue} />
        )
      ) : (
        <MenuTile href="/admin/jobs" title={t("timelineTitle")} value={unavailable} />
      )}
      <div className="grid grid-cols-2 gap-3">
        <MenuTile
          href="/admin/market"
          title={t("marketTitle")}
          value={
            market ? (
              <span className="grid">
                <span className="tabular text-display font-light">
                  {market.active}
                  <span className="text-heading text-muted-foreground">/{market.total}</span>
                </span>
                <span>{t("tileMarketActive")}</span>
              </span>
            ) : (
              unavailable
            )
          }
          status={
            market && (market.paused || market.noKey || market.off)
              ? [
                  market.paused ? t("tilePaused", { count: market.paused }) : null,
                  market.noKey ? t("tileNoKey", { count: market.noKey }) : null,
                  market.off ? t("tileOff", { count: market.off }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : undefined
          }
        />
        <MenuTile
          href="/admin/users"
          title={t("usersTitle")}
          value={
            users ? (
              <span className="grid">
                <span className="tabular text-display font-light">{users.count}</span>
              </span>
            ) : (
              unavailable
            )
          }
          status={
            users?.newest
              ? `${t("usersTileNewest", { email: users.newest.email })} ${fmt.date(new Date(users.newest.createdAt))}`
              : undefined
          }
        />
      </div>
      <MenuTile
        href="/admin/ai"
        title={t("aiTitle")}
        value={
          data.ai.status === "ok" ? (
            <span className="grid gap-2">
              <AiTaskSummary
                ai={data.ai.data}
                task="vision"
                strategy={data.importStrategy.status === "ok" ? data.importStrategy.data : null}
              />
              <AiTaskSummary ai={data.ai.data} task="chat" strategy={null} />
            </span>
          ) : (
            unavailable
          )
        }
      />
      <MenuTile
        href="/admin/storage"
        title={t("storageTitle")}
        value={
          data.stats.status === "ok" ? (
            <span className="grid gap-2">
              <StorageTileFigures data={data} fmt={fmt} />
              {split && (
                <span
                  aria-hidden
                  className="flex h-2 overflow-hidden rounded-pill bg-muted shadow-[inset_0_0_0_1px_var(--line)]"
                >
                  <span
                    className="min-w-1 bg-foreground"
                    style={{ width: `${(split.pocket / split.total) * 100}%` }}
                  />
                  <span
                    className="bg-muted-foreground/60"
                    style={{ width: `${(split.other / split.total) * 100}%` }}
                  />
                </span>
              )}
            </span>
          ) : (
            unavailable
          )
        }
        status={
          os?.configured && !os.error
            ? [
                os.provider && os.objectCount != null && os.totalBytes != null
                  ? t("storageTileObjects", {
                      provider: os.provider,
                      count: fmt.count(os.objectCount),
                      size: fmt.bytes(os.totalBytes),
                    })
                  : os.provider,
                os.diskTotalBytes != null
                  ? t("storageTileDisk", { size: fmt.bytes(os.diskTotalBytes) })
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
      />
      <MenuTile
        href="/admin/audit"
        title={t("auditTitle")}
        value={audit ? (latest ? latest.action : t("auditEmpty")) : unavailable}
        status={
          latest
            ? `${latest.actorEmail ?? latest.actorSub} · ${fmt.date(new Date(latest.at))}`
            : undefined
        }
      />
    </SettingsMenu>
  );
}

function StorageTileFigures({ data, fmt }: { data: AdminPageData; fmt: AdminFormat }) {
  const ta = useTranslations("Admin");
  if (data.stats.status !== "ok") return null;
  const { db, objectStorage: os } = data.stats.data;
  return (
    <span className="grid grid-cols-2 gap-3">
      <span className="grid">
        <span className="text-body-sm text-muted-foreground">{ta("statsDatabaseSize")}</span>
        <span className="tabular text-heading font-light">
          {db.sizeBytes !== null ? fmt.bytes(db.sizeBytes) : "—"}
        </span>
      </span>
      {os.configured && os.freeBytes != null && (
        <span className="grid">
          <span className="text-body-sm text-muted-foreground">{ta("storageFreeBytes")}</span>
          <span className="tabular text-heading font-light">{fmt.bytes(os.freeBytes)}</span>
        </span>
      )}
    </span>
  );
}

/**
 * The Admin page. From 760px one scrolling page under pinned jump pills: Overview (attention
 * strip, jobs timeline), Jobs, Market data, AI, Storage & database, Users, Audit log. Below 760px
 * `/admin` is a menu of glanceable boxes and each section is its own sub-page (`/admin/<section>`,
 * back to the overview).
 */
export function AdminView({
  data,
  section,
  meId,
  meIsAdmin,
  localAuth,
}: {
  data: AdminPageData;
  /** A phone sub-page; undefined on the overview. */
  section?: AdminSection;
  meId: string;
  meIsAdmin: boolean;
  localAuth: boolean;
}) {
  const t = useTranslations("AdminView");
  const tf = useTranslations("SettingsFrame");
  const ta = useTranslations("Admin");
  const client = useApiClient();
  const now = useNow(data.now, data.nowPinned);
  const fmt = useAdminFormat(now);
  const jobs = useJobsView(data, client, now);
  useWideToOverview(section);

  const show = (s: AdminSection) => section === undefined || section === s;

  const jobsBox =
    jobs.health !== null ? (
      <JobsBox
        health={jobs.health}
        runs={jobs.runs}
        fmt={fmt}
        schedulerAvailable={jobs.schedulerAvailable}
      />
    ) : (
      <Unavailable title={t("jobsTitle")} />
    );
  const market =
    data.providers.status === "ok" ? (
      <MarketSection client={client} initial={data.providers.data} now={now} fmt={fmt} />
    ) : (
      <Unavailable title={t("marketTitle")} />
    );
  const ai =
    data.ai.status === "ok" ? (
      <AiSection
        client={client}
        initial={data.ai.data}
        importStrategy={data.importStrategy.status === "ok" ? data.importStrategy.data : null}
      />
    ) : (
      <Unavailable title={t("aiTitle")} />
    );
  const storage = (
    <StorageSection
      client={client}
      stats={data.stats.status === "ok" ? data.stats.data : null}
      storage={data.storage.status === "ok" ? data.storage.data : null}
      fmt={fmt}
    />
  );
  const users =
    data.users.status === "ok" ? (
      <UsersSection
        client={client}
        initial={data.users.data}
        meId={meId}
        meIsAdmin={meIsAdmin}
        localAuth={localAuth}
        fmt={fmt}
      />
    ) : (
      <Unavailable title={t("usersTitle")} />
    );

  const audit =
    data.audit.status === "ok" ? (
      <AuditSection entries={data.audit.data} fmt={fmt} />
    ) : (
      <Unavailable title={t("auditTitle")} />
    );

  if (section) {
    // A phone sub-page: its own header (back to the overview) and only its section.
    return (
      <SettingsFrame
        header={
          <PageHeader
            title={t(SECTION_TITLE[section])}
            subtitle={<span>{t(SECTION_HINT[section])}</span>}
            backHref="/admin"
            backLabel={t("backToOverview")}
            className="mb-0"
          />
        }
      >
        {section === "jobs" && jobsBox}
        {section === "market" && market}
        {section === "ai" && ai}
        {section === "storage" && storage}
        {section === "users" && users}
        {section === "audit" && audit}
      </SettingsFrame>
    );
  }

  const pills = [
    { id: "overview", label: t("jumpOverview") },
    { id: "jobs", label: t("jobsTitle"), alert: jobsPillAlert(t, jobs) },
    { id: "market", label: t("marketTitle") },
    { id: "ai", label: t("aiTitle") },
    { id: "storage", label: t("storageTitle") },
    { id: "users", label: t("usersTitle") },
    { id: "audit", label: t("auditTitle") },
  ];

  return (
    <SettingsFrame
      header={
        <PageHeader
          title={ta("title")}
          subtitle={<span>{t("subtitle")}</span>}
          backHref="/settings"
          backLabel={t("backToSettings")}
          className="mb-0"
        />
      }
      pills={<JumpPills items={pills} label={tf("jumpLabel")} />}
    >
      <SettingsSection id="overview" label={t("jumpOverview")}>
        <AttentionStrip
          health={jobs.health}
          runs={jobs.runs}
          fmt={fmt}
          schedulerAvailable={jobs.schedulerAvailable}
          unmapped={data.unmapped}
          providers={data.providers.status === "ok" ? data.providers.data.providers : []}
          encryptionEnabled={
            data.providers.status === "ok" ? data.providers.data.encryptionEnabled : null
          }
        />
        {jobs.health && (
          <section
            aria-labelledby="admin-timeline-title"
            className="hidden min-w-0 flex-col gap-3 rounded-box bg-card p-[1.125rem] text-card-foreground tab:flex"
          >
            <div>
              <h2 id="admin-timeline-title" className="text-heading font-medium">
                {t("timelineTitle")}
              </h2>
              <p className="text-body-sm text-muted-foreground">
                {jobsSummaryText(t, summarizeJobs(jobs.health), jobs.schedulerAvailable)}
              </p>
            </div>
            <JobsTimeline
              health={jobs.health}
              now={now}
              fmt={fmt}
              schedulerAvailable={jobs.schedulerAvailable}
            />
          </section>
        )}
      </SettingsSection>

      <PhoneMenu data={data} jobs={jobs} fmt={fmt} now={now} />

      <div className="hidden min-w-0 gap-5 pt-2 tab:grid">
        {show("jobs") && <SettingsSection id="jobs">{jobsBox}</SettingsSection>}
        {show("market") && <SettingsSection id="market">{market}</SettingsSection>}
        {show("ai") && <SettingsSection id="ai">{ai}</SettingsSection>}
        {show("storage") && <SettingsSection id="storage">{storage}</SettingsSection>}
        {show("users") && <SettingsSection id="users">{users}</SettingsSection>}
        {show("audit") && <SettingsSection id="audit">{audit}</SettingsSection>}
      </div>
    </SettingsFrame>
  );
}

/** The Jobs pill's alert text (#1416), appended to its accessible name ("Jobs, 1 failed"). */
function jobsPillAlert(
  t: ReturnType<typeof useTranslations<"AdminView">>,
  jobs: { health: JobHealth[] | null; schedulerAvailable: boolean },
): string | undefined {
  const alert = jobsAlert(jobs.health, jobs.schedulerAvailable);
  if (!alert) return undefined;
  if (alert.kind === "failed") return t("pillJobsFailed", { count: alert.count });
  if (alert.kind === "late") return t("pillJobsLate", { count: alert.count });
  return t("attentionSchedulerOff");
}
