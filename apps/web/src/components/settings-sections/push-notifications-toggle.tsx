"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useApiClient } from "@/lib/api";
import { pushSupported, urlBase64ToUint8Array } from "@/lib/push";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { useSaveToast } from "@/components/ui/save-toast";
import { SettingRow } from "@/components/settings-page/parts";

type Availability = "loading" | "off" | "unsupported" | "ready";

/**
 * Opt-in for Web Push on THIS device (a subscription belongs to one browser profile): one
 * Settings row, with "Send a test" beside the switch while it is on. Renders nothing when the
 * server has no VAPID keys, so there is never a dead control. Switching saves at once and is
 * confirmed by the save toast (no Undo: a browser permission prompt cannot be replayed); a
 * failure shows "Could not save" with Retry.
 */
export function PushNotificationsToggle() {
  const t = useTranslations("Settings");
  const tp = useTranslations("SettingsPage");
  const api = useApiClient();
  const [availability, setAvailability] = useState<Availability>("loading");
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const labelId = useId();
  const toast = useSaveToast();

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const cfg = await api.getPushConfig();
        if (!active) return;
        if (!cfg.enabled || !cfg.publicKey) return setAvailability("off");
        if (!pushSupported()) return setAvailability("unsupported");
        setPublicKey(cfg.publicKey);
        const registration = await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        if (!active) return;
        setOn(Boolean(existing) && Notification.permission === "granted");
        setAvailability("ready");
      } catch {
        if (active) setAvailability("off");
      }
    })();
    return () => {
      active = false;
    };
  }, [api]);

  async function enable() {
    if (!publicKey) return;
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        // Not a failed save: the browser said no, and only its own settings can undo that.
        setMessage(t("notificationsDenied"));
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error("bad sub");
      await api.subscribePush({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      });
      setOn(true);
      toast.saved();
    } catch {
      toast.failed(() => void enable());
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setMessage(null);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await api.unsubscribePush(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setOn(false);
      toast.saved();
    } catch {
      toast.failed(() => void disable());
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.testPush();
      if (res.sent > 0) toast.done(t("notificationsTestSent"));
      else setMessage(t("notificationsError"));
    } catch {
      setMessage(t("notificationsError"));
    } finally {
      setBusy(false);
    }
  }

  if (availability === "loading" || availability === "off") return null;

  return (
    <div>
      <SettingRow
        label={t("notificationsLabel")}
        labelId={labelId}
        hint={
          availability === "unsupported" ? t("notificationsUnsupported") : t("notificationsHint")
        }
        hintAlways={availability === "unsupported"}
      >
        {on && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void sendTest()}
          >
            {tp("sendTest")}
          </Button>
        )}
        <Switch
          checked={on}
          disabled={busy || availability === "unsupported"}
          aria-labelledby={labelId}
          onCheckedChange={(next) => void (next ? enable() : disable())}
        />
      </SettingRow>
      {message && (
        <p role="status" className="pb-2.5 text-body-sm text-muted-foreground">
          {message}
        </p>
      )}
    </div>
  );
}
