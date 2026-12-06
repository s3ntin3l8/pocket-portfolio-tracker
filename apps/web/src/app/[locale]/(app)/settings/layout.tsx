/**
 * `/settings/*` has no shared chrome of its own: Settings is one page (`SettingsPage`) with its
 * own header, pills and side column. The old `/settings/portfolios*` routes redirect to Accounts.
 */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
