import { getLocale, getTranslations } from "next-intl/server";
import { Link2, TriangleAlert } from "lucide-react";
import {
  loadAccountHolders,
  loadAdminJobs,
  loadAdminUnmappedEventTypes,
  loadApiTokens,
  loadHouseholdTotal,
  loadIbkrConnection,
  loadLastIntegrityReport,
  loadMe,
  loadPortfoliosList,
  loadPreferences,
  loadTrConnection,
  serverNow,
  type IbkrConnectionResult,
  type TrConnectionResult,
} from "@/lib/server-api";
import { authViaKey } from "@/lib/auth-label";
import { isDevAuthBypass } from "@/lib/dev-auth";
import { APP_VERSION } from "@/lib/version";
import { cn } from "@/lib/utils";
import { Link } from "@/i18n/navigation";
import { AppVersion } from "@/components/app-version";
import { ApiTokens } from "@/components/api-tokens";
import { McpConnectRow } from "@/components/mcp-connect-card";
import { IntegrityCheck } from "@/components/integrity-check";
import { HistoryRecheck } from "@/components/history-recheck";
import { DeleteAccount } from "@/components/delete-account";
import { DisplayCurrency } from "@/components/display-currency";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { ShortcutsToggle } from "@/components/shortcuts-toggle";
import { PushNotificationsToggle } from "@/components/settings-sections/push-notifications-toggle";
import { SettingsInstallItem } from "@/components/settings-install-item";
import { AssistantHistoryToggle } from "@/components/settings-sections/assistant-history-toggle";
import {
  AssistantAttachmentsToggle,
  AttachmentsWarning,
} from "@/components/settings-sections/assistant-attachments-toggle";
import {
  BenchmarksField,
  CostBasisCards,
  RetirementAgeField,
  RiskFreeRateField,
  TaxCodeCards,
} from "@/components/settings-page/investing";
import {
  GroupGrid,
  Rows,
  SectionBox,
  SettingRow,
  SettingsGroup,
} from "@/components/settings-page/parts";
import { IntegritySeed } from "@/components/settings-page/integrity-store";
import { AccountsBox, DataChecksRow, ServerBox, SignInBox } from "@/components/settings-page/side";
import { SettingsPhoneMenu } from "@/components/settings-page/menu";
import { SettingsView, type SettingsSectionView } from "@/components/settings-page/settings-view";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "@/components/settings-page/sections";
import {
  accountsSummary,
  accountsTileStatus,
  serverNeedsAttention,
  serverStatus,
  type ServerStatus,
} from "@/components/settings-page/status";

/**
 * Settings, the one page behind `/settings` and its sub-routes (`/settings/preferences`,
 * `…/investing`, `…/assistant`, `…/maintenance`). Loads everything once; `SettingsView` decides
 * per width what shows (the one page from 760px, the menu and a sub-page on phones).
 */
export async function SettingsPage({ active }: { active: SettingsSectionId | null }) {
  const t = await getTranslations("Settings");
  const tp = await getTranslations("SettingsPage");

  const preferencesLoad = loadPreferences();
  const [me, prefs, tokens, tr, ibkr, portfoliosResult, holders, lastChecks, household] =
    await Promise.all([
      loadMe(),
      preferencesLoad,
      loadApiTokens(),
      loadTrConnection(),
      loadIbkrConnection(),
      loadPortfoliosList(),
      loadAccountHolders(),
      loadLastIntegrityReport(),
      // Only the phone menu (`/settings`) shows the total: sub-pages don't ask for it.
      active === null ? preferencesLoad.then(loadHouseholdTotal) : null,
    ]);
  // Admin status only for admins (`loadMe` may fail: then no Admin pill or Server box).
  const [jobs, unmapped] = me?.isAdmin
    ? await Promise.all([loadAdminJobs(), loadAdminUnmappedEventTypes()])
    : [null, []];
  const server = me?.isAdmin
    ? serverStatus(jobs?.status === "ok" ? jobs : null, unmapped.length, new Date(serverNow().now))
    : null;
  const serverLine = server ? serverStatusLine(server, tp) : null;
  const serverAlert = serverNeedsAttention(server);

  const summary = accountsSummary({
    portfolios: portfoliosResult.portfolios,
    holders,
    tr: tr.status === "ok" ? tr.data : null,
    ibkr: ibkr.status === "ok" ? ibkr.data : null,
    taxRegime: prefs?.taxRegime ?? null,
  });
  const counts = [
    tp("people", { count: summary.people }),
    tp("depots", { count: summary.depots }),
  ].join("\u00a0· ");
  const attention =
    summary.attention > 0 ? tp("needAttention", { count: summary.attention }) : null;
  const tileCounts = accountsTileStatus({
    counts,
    // No depots: nothing to total, as on the Accounts page.
    household: summary.depots > 0 ? household : null,
    locale: await getLocale(),
    excludes: (currencies) => tp("accountsTotalExcludes", { currencies }),
  });

  const taxRegime = prefs?.taxRegime ?? "DE";
  const costBasisMode = prefs?.costBasisMode ?? "purchase_price";
  const benchmarks = prefs?.benchmarkSymbols ?? [];
  const passwordAvailable = Boolean(process.env.AUTH_LOCAL_SECRET) && me !== null;
  const version = (
    <AppVersion
      key="version-link"
      // The name starts with the visible "v…" (axe label-content-name-mismatch).
      ariaLabel={`v${APP_VERSION} · ${tp("releaseNotes")}`}
      className="text-body-sm text-muted-foreground transition-colors hover:text-foreground"
    />
  );

  // Keyed by section, so a section added to SETTINGS_SECTIONS fails to compile until it is built.
  const byId: Record<SettingsSectionId, SettingsSectionView> = {
    investing: {
      id: "investing",
      label: t("navInvesting"),
      about: {
        lead: tp("aboutInvestingLead"),
        items: [
          { term: t("investingTaxLabel"), text: tp("aboutTaxCode") },
          { term: t("investingCostBasisLabel"), text: tp("aboutCostBasis") },
          { term: tp("benchmarksTerm"), text: t("benchmarkSymbolHint") },
          { term: t("riskFreeRateLabel"), text: t("riskFreeRateHint") },
          { term: t("retirementAge"), text: t("retirementAgeHint") },
        ],
      },
      node: (
        <SectionBox key="investing" title={t("navInvesting")} lead>
          <GroupGrid cols>
            <SettingsGroup title={t("investingTaxLabel")} lead>
              <TaxCodeCards value={taxRegime} />
            </SettingsGroup>
            <SettingsGroup title={t("investingCostBasisLabel")}>
              <CostBasisCards value={costBasisMode} />
            </SettingsGroup>
            <SettingsGroup title={tp("forecastTitle")} className="desk:col-span-2">
              <Rows>
                <div className="grid desk:grid-cols-2 desk:gap-x-8 max-desk:divide-y max-desk:divide-line">
                  <RetirementAgeField age={prefs?.retirementAge ?? null} />
                  <RiskFreeRateField rate={prefs?.riskFreeRate ?? null} />
                </div>
                <BenchmarksField symbols={benchmarks} />
              </Rows>
            </SettingsGroup>
          </GroupGrid>
        </SectionBox>
      ),
    },
    preferences: {
      id: "preferences",
      label: t("preferences"),
      about: {
        lead: tp("aboutPreferencesLead"),
        items: [
          { term: t("displayCurrency"), text: t("displayCurrencyHint") },
          { term: t("shortcutsLabel"), text: t("shortcutsHint") },
          { term: tp("notificationsTerm"), text: t("notificationsHint") },
        ],
      },
      node: (
        <SectionBox key="preferences" title={t("preferences")}>
          <GroupGrid cols>
            <SettingsGroup title={tp("displayTitle")} lead>
              <Rows>
                <SettingRow label={t("displayCurrency")} hint={tp("displayCurrencyShort")} stack>
                  <DisplayCurrency current={me?.displayCurrency ?? ""} />
                </SettingRow>
                <SettingRow label={t("language")} stack>
                  <LocaleSwitcher />
                </SettingRow>
                <SettingRow label={t("appearance")} stack>
                  <ThemeSwitcher />
                </SettingRow>
              </Rows>
            </SettingsGroup>
            <SettingsGroup title={tp("deviceTitle")}>
              <Rows>
                <SettingRow
                  label={t("shortcutsLabel")}
                  labelId="shortcuts-label"
                  longHint={t("shortcutsHint")}
                >
                  <ShortcutsToggle labelledBy="shortcuts-label" />
                </SettingRow>
                <PushNotificationsToggle />
                <SettingsInstallItem />
              </Rows>
            </SettingsGroup>
          </GroupGrid>
        </SectionBox>
      ),
    },
    assistant: {
      id: "assistant",
      label: tp("assistantTitle"),
      about: {
        lead: tp("aboutAssistantLead"),
        items: [
          { term: tp("conversationsTerm"), text: t("assistantHistoryHint") },
          { term: tp("documentsTerm"), text: t("assistantAttachmentsHint") },
          { term: tp("tokensTitle"), text: t("tokensHint") },
        ],
      },
      node: (
        <SectionBox key="assistant" title={tp("assistantTitle")}>
          <GroupGrid>
            <SettingsGroup title={t("assistantLabel")} lead>
              <div className="grid desk:grid-cols-2 desk:gap-x-8 max-desk:divide-y max-desk:divide-line">
                <AssistantHistoryToggle enabled={prefs?.assistantSaveHistory ?? false} />
                <AssistantAttachmentsToggle enabled={prefs?.assistantAttachments ?? false} />
              </div>
              <AttachmentsWarning />
            </SettingsGroup>
            <ApiTokens
              initialTokens={tokens.status === "ok" ? tokens.data : []}
              failure={tokens.status === "ok" ? null : tokens}
            >
              <McpConnectRow />
            </ApiTokens>
          </GroupGrid>
        </SectionBox>
      ),
    },
    maintenance: {
      id: "maintenance",
      label: tp("maintenanceTitle"),
      about: {
        lead: tp("aboutMaintenanceLead"),
        items: [
          { term: t("integrityTitle"), text: t("integrityHint") },
          { term: t("historyRecheckTitle"), text: t("historyRecheckHint") },
          { term: t("dataSourcesLabel"), text: tp("sourcesNote") },
        ],
      },
      node: (
        <SectionBox key="maintenance" title={tp("maintenanceTitle")}>
          <GroupGrid>
            <IntegrityCheck lead />
            <HistoryRecheck />
            <ConnectedSources tr={tr} ibkr={ibkr} />
            {me && <DeleteAccount email={me.email} local={me.authSub.startsWith("local|")} />}
          </GroupGrid>
        </SectionBox>
      ),
    },
  };
  const sections = SETTINGS_SECTIONS.map((id) => byId[id]);

  const benchmarksLabel = tp("benchmarksCount", { count: benchmarks.length });
  const menu = (
    <SettingsPhoneMenu
      key="menu"
      identity={me ? { name: me.name, email: me.email } : null}
      accounts={{ counts: tileCounts, attention }}
      server={me?.isAdmin ? { line: serverLine, alert: serverAlert } : null}
      values={{
        displayCurrency: me?.displayCurrency ?? "",
        investing: [
          taxRegime === "ID" ? t("taxCodeIndonesia") : t("taxCodeGermany"),
          costBasisMode === "total_paid" ? t("costBasisTotalPaid") : t("costBasisPurchasePrice"),
          benchmarksLabel,
        ].join("\u00a0· "),
        assistant: [
          tokens.status === "ok"
            ? tp("tokensCount", { count: tokens.data.length })
            : tp("tokensUnavailable"),
          prefs?.assistantSaveHistory ? tp("conversationsKept") : tp("conversationsNotKept"),
        ].join("\u00a0· "),
      }}
      version={version}
    />
  );

  return (
    <IntegritySeed report={lastChecks}>
      <SettingsView
        active={active}
        sections={sections}
        menu={menu}
        admin={me?.isAdmin ? { alert: serverAlert } : null}
        side={{
          accounts: <AccountsBox key="accounts" counts={counts} attention={attention} />,
          server: me?.isAdmin ? (
            <ServerBox key="server" line={serverLine} alert={serverAlert} />
          ) : null,
          signIn: me ? (
            <SignInBox
              key="sign-in"
              name={me.name}
              email={me.email}
              authLine={t(authViaKey(me.authSub, isDevAuthBypass()), { email: me.email })}
              passwordAvailable={passwordAvailable}
            />
          ) : null,
          dataChecks: <DataChecksRow key="data-checks" />,
          version: (
            <div key="version" className="px-1">
              {version}
            </div>
          ),
        }}
      />
    </IntegritySeed>
  );
}

type Translate = Awaited<ReturnType<typeof getTranslations<"SettingsPage">>>;

/** "1 job failed · 1 job late · 4 need attention", or "All jobs on time". */
export function serverStatusLine(status: ServerStatus, tp: Translate): string {
  const parts = [
    status.schedulerOff ? tp("serverSchedulerOff") : null,
    status.failed > 0 ? tp("serverFailed", { count: status.failed }) : null,
    status.late > 0 ? tp("serverLate", { count: status.late }) : null,
    status.attention > 0 ? tp("needAttention", { count: status.attention }) : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(" · ") : tp("serverOk");
}

/**
 * Connected sources (read-only): each broker sync with its status and On/Off, linking to the
 * depot page in Accounts, where the connection is managed.
 */
export async function ConnectedSources({
  tr,
  ibkr,
}: {
  tr: TrConnectionResult;
  ibkr: IbkrConnectionResult;
}) {
  const t = await getTranslations("Settings");
  const tp = await getTranslations("SettingsPage");
  const ttr = await getTranslations("TradeRepublic");
  const tibkr = await getTranslations("InteractiveBrokers");

  const trConnection = tr.status === "ok" ? tr.data : null;
  const ibkrConnection = ibkr.status === "ok" ? ibkr.data : null;
  type SourceRow = {
    key: string;
    label: string;
    status: string;
    on: boolean;
    problem: boolean;
    failed?: boolean;
    portfolioId?: string | null;
  };

  const sources: SourceRow[] = [
    ...(tr.status !== "ok"
      ? [
          {
            key: "tr",
            label: t("dataSourceTr"),
            status: tp("sourceLoadFailed"),
            on: false,
            problem: true,
            failed: true,
          },
        ]
      : trConnection && trConnection.status !== "disconnected"
        ? [
            {
              key: "tr",
              label: t("dataSourceTr"),
              // A status the catalogue doesn't know yet must not render the key path.
              status: ttr.has(`status.${trConnection.status}`)
                ? ttr(`status.${trConnection.status}`)
                : ttr("statusOther"),
              on: trConnection.status === "connected",
              problem: trConnection.status === "expired" || trConnection.status === "error",
              portfolioId: trConnection.portfolioId,
            },
          ]
        : []),
    ...(ibkr.status !== "ok"
      ? [
          {
            key: "ibkr",
            label: t("dataSourceIbkr"),
            status: tp("sourceLoadFailed"),
            on: false,
            problem: true,
            failed: true,
          },
        ]
      : ibkrConnection && ibkrConnection.status !== "disconnected"
        ? [
            {
              key: "ibkr",
              label: t("dataSourceIbkr"),
              status: tibkr.has(`status.${ibkrConnection.status}`)
                ? tibkr(`status.${ibkrConnection.status}`)
                : tibkr("statusOther"),
              on: ibkrConnection.status === "connected",
              problem: ibkrConnection.status === "expired" || ibkrConnection.status === "error",
              portfolioId: ibkrConnection.portfolioId,
            },
          ]
        : []),
  ];

  return (
    <SettingsGroup title={t("dataSourcesLabel")}>
      {sources.length === 0 ? (
        <p className="py-2.5 text-body-sm text-muted-foreground">{tp("sourcesNone")}</p>
      ) : (
        <ul className="grid desk:grid-cols-2 desk:gap-x-8">
          {sources.map((s) => {
            const body = (
              <>
                {s.problem ? (
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                ) : (
                  <Link2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-medium">{s.label}</span>
                  <span className="block truncate text-body-sm text-muted-foreground">
                    {s.status}
                  </span>
                </span>
                {/* Neutral status (colour means gain or loss only): "on" is an ink outline. */}
                {!s.failed && (
                  <span
                    className={cn(
                      "shrink-0 rounded-pill px-2.5 text-micro font-semibold uppercase tracking-label",
                      s.on
                        ? "text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)]"
                        : "text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)]",
                    )}
                  >
                    {s.on ? t("dataSourceOn") : t("dataSourceOff")}
                  </span>
                )}
              </>
            );
            const row = "flex min-h-hit items-start gap-3 py-2.5";
            return (
              <li key={s.key} className="border-t border-line first:border-t-0 desk:border-t-0">
                {s.portfolioId ? (
                  <Link
                    href={`/accounts/depot/${s.portfolioId}#connection`}
                    className={cn(
                      row,
                      "rounded-tile transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    )}
                  >
                    {body}
                  </Link>
                ) : (
                  <div className={row}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-body-sm text-muted-foreground tab:hidden">{tp("sourcesNote")}</p>
    </SettingsGroup>
  );
}
