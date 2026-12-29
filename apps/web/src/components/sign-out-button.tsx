"use client";

import { signOut } from "next-auth/react";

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
