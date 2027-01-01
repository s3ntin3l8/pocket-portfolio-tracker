import type { AdminAiTask } from "@portfolio/api-client";

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

export type TaskFallback = Pick<NonNullable<AdminAiTask["fallback"]>, "provider" | "model">;

export const TASK_SAVE_ERRORS = {
  fallback_same_as_primary: "aiFallbackSameAsPrimary",
  fallback_not_local: "aiFallbackNotLocal",
  fallback_needs_primary: "aiFallbackNeedsPrimary",
  fallback_model_required: "aiFallbackModelRequired",
  provider_not_configured: "aiProviderNotConfigured",
} as const;
