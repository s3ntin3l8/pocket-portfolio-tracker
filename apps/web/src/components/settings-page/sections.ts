/**
 * The Settings sections, in page order. A plain module (no "use client"), so the route can read
 * the list on the server: imported from a client module it would be a client reference.
 */
export const SETTINGS_SECTIONS = ["investing", "preferences", "assistant", "maintenance"] as const;
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number];

export function isSettingsSection(value: string): value is SettingsSectionId {
  return (SETTINGS_SECTIONS as readonly string[]).includes(value);
}
