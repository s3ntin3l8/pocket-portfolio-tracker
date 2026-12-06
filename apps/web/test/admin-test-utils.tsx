import { vi } from "vitest";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import messages from "../messages/en.json";
import { useAdminFormat } from "../src/components/admin/format";

/** The save-toast spy every admin test reads (`vi.mock` of save-toast returns it). */
export function makeToast() {
  return { saved: vi.fn(), failed: vi.fn(), done: vi.fn() };
}

export const NOW = new Date("2026-12-06T16:02:00Z");

export function renderIntl(ui: ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      {ui}
    </NextIntlClientProvider>,
  );
}

/** Renders a child with the Admin page's formatter (fixed "now"). */
export function WithFmt({
  now = NOW,
  children,
}: {
  now?: Date;
  children: (fmt: ReturnType<typeof useAdminFormat>) => ReactNode;
}) {
  const fmt = useAdminFormat(now);
  return <>{children(fmt)}</>;
}
