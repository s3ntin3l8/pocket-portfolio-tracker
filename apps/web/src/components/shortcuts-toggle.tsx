"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Switch } from "@/components/ui/switch";
import { useAutoSave } from "@/lib/use-auto-save";
import { readShortcutsEnabled, writeShortcutsEnabled } from "@/lib/shortcut-preference";

/** The single-key shortcuts switch (stored in this browser only), saved at once with Undo. */
export function ShortcutsToggle({ labelledBy }: { labelledBy?: string }) {
  const t = useTranslations("Settings");
  const [stored, setStored] = useState(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStored(readShortcutsEnabled());
  }, []);
  const auto = useAutoSave({
    value: stored,
    save: async (next: boolean) => writeShortcutsEnabled(next),
  });
  return (
    <Switch
      id="shortcuts-enabled"
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : t("shortcutsLabel")}
      checked={auto.value}
      onCheckedChange={(v) => void auto.commit(v)}
    />
  );
}
