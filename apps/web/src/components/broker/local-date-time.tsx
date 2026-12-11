"use client";

import { useSyncExternalStore } from "react";
import { useLocale } from "next-intl";

const noopSubscribe = () => () => {};

/**
 * A timestamp in the reader's own time zone. The server rendering the page cannot know that
 * zone, so it renders nothing and the client fills the time in right after hydration: never a
 * hydration mismatch, and never the server's zone left on screen.
 */
export function LocalDateTime({ iso }: { iso: string }) {
  const locale = useLocale();
  const text = useSyncExternalStore(
    noopSubscribe,
    () => new Date(iso).toLocaleString(locale),
    () => "",
  );
  return <time dateTime={iso}>{text}</time>;
}
