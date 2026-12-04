"use client";

import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/**
 * Drops the per-user runtime caches (keeping the public static and precache ones) and signs
 * out, back to the landing page. Shared by the Settings card and the frame's menu so every
 * sign-out path clears the same caches.
 */
export async function signOutAndClearCaches(): Promise<void> {
  if ("caches" in window) {
    const names = await window.caches.keys();
    await Promise.all(
      names
        .filter((name) => name !== "public-static-v1" && !name.startsWith("serwist-precache"))
        .map((name) => window.caches.delete(name)),
    );
  }
  await signOut({ callbackUrl: "/" });
}

/**
 * Signs the user out and returns to the landing page: a full-width outline pill (DESIGN.md
 * "Buttons"). Neutral, not red: signing out loses nothing, and colour means gain or loss only.
 */
export function SignOutButton() {
  const t = useTranslations("Settings");
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => void signOutAndClearCaches()}
      className="w-full"
    >
      <LogOut aria-hidden />
      {t("signOut")}
    </Button>
  );
}
