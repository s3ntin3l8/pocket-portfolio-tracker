import { Card } from "@/components/ui/card";
import { getLocale, getTranslations } from "next-intl/server";
import type { AdminUser } from "@portfolio/api-client";
import { AdminUserActions } from "@/components/admin-user-actions";
import { formatBytes } from "@/lib/utils";

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <span className="tabular rounded-pill px-2.5 py-0.5 text-body-sm text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)]">
      {children}
    </span>
  );
}

/**
 * One box of user rows (DESIGN.md "Boxes", rows divided by a 1px line), the same shape at
 * every breakpoint. Each row: email + join date + actions on one line, name below, then a
 * wrapped row of neutral count pills.
 */
export async function AdminUsersTable({ users }: { users: AdminUser[] }) {
  const t = await getTranslations("Admin");
  const locale = await getLocale();

  if (users.length === 0) {
    return <p className="text-body-sm text-muted-foreground">{t("usersNoUsers")}</p>;
  }

  return (
    <Card className="overflow-hidden px-3.5 tab:px-[1.125rem]">
      {users.map((u, i) => (
        <div key={u.id} className={i > 0 ? "border-t border-line py-3" : "py-3"}>
          <div className="flex items-center gap-2.5">
            <span className="min-w-0 flex-1 truncate text-body font-medium">{u.email}</span>
            <span className="tabular shrink-0 text-body-sm text-muted-foreground">
              {new Date(u.createdAt).toLocaleDateString(locale)}
            </span>
            <AdminUserActions
              userId={u.id}
              email={u.email}
              onboardingCompleted={u.onboardingCompletedAt !== null}
            />
          </div>
          <div className="text-body-sm text-muted-foreground">{u.name ?? "—"}</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Pill>
              {u.portfolioCount} {t("usersPortfolios")}
            </Pill>
            <Pill>
              {u.transactionCount} {t("usersTransactions")}
            </Pill>
            <Pill>
              {u.documentCount} {t("usersDocuments")}
            </Pill>
            <Pill>{formatBytes(u.storageBytes, locale)}</Pill>
            <Pill>
              {u.tokenCount} {t("usersTokens")}
            </Pill>
          </div>
        </div>
      ))}
    </Card>
  );
}
