"use client";

import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";
import { useTranslations } from "next-intl";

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
 * Signs the user out and returns to the landing page. Rendered as the reference's
 * full-width red "Sign out" card (card surface, destructive-red icon + label).
 */
export function SignOutButton() {
  const t = useTranslations("Settings");
  return (
    <button
      type="button"
      onClick={() => void signOutAndClearCaches()}
      className="flex w-full items-center justify-center gap-2 rounded-lg bg-card py-3.5 text-sm font-bold text-destructive shadow-card transition-colors hover:bg-destructive/5"
    >
      <LogOut className="size-4" />
      {t("signOut")}
    </button>
  );
}
