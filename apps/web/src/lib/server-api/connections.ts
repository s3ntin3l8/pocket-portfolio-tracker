import type { TrConnection, IbkrConnection } from "@portfolio/api-client";
import { classifyFailure, type DataFailure } from "@/lib/data-status";
import { getServerApi } from "./_shared";

export type TrConnectionResult = { status: "ok"; data: TrConnection | null } | DataFailure;

export async function loadTrConnection(): Promise<TrConnectionResult> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    return { status: "ok", data: await api.getTrConnection() };
  } catch (err) {
    return classifyFailure(err);
  }
}

export type IbkrConnectionResult = { status: "ok"; data: IbkrConnection | null } | DataFailure;

export async function loadIbkrConnection(): Promise<IbkrConnectionResult> {
  const api = await getServerApi();
  if (!api) return { status: "unauthorized" };
  try {
    return { status: "ok", data: await api.getIbkrConnection() };
  } catch (err) {
    return classifyFailure(err);
  }
}
