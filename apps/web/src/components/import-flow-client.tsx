"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ImportFlow } from "@/components/import-flow";
import { ImportWorkspace } from "@/components/import-flow/import-workspace";
import type { SidePortfolio } from "@/components/import-flow/import-side";
import { useAddShell } from "@/components/add-flow/slots";
import type { ImportTargetPortfolio } from "@/components/import-flow/types";
import { useImportClient } from "@/lib/use-import-client";
import { useImportTasks } from "@/components/import-tasks-provider";
import { syncUrlParams } from "@/lib/url-state";

// Must match SHARE_CACHE in src/app/sw.ts — where the share-target handler
// stashes shared files.
const SHARE_CACHE = "share-target";

function decodeFilename(header: string | null): string | null {
  if (!header) return null;
  try {
    return decodeURIComponent(header) || null;
  } catch {
    return header;
  }
}

/** Pull all files the SW stashed for a `?shared=1` navigation, then clear them. */
async function takeSharedFiles(): Promise<File[]> {
  if (typeof caches === "undefined") return [];
  const cache = await caches.open(SHARE_CACHE);
  const requests = await cache.keys();
  if (requests.length === 0) return [];

  const files: File[] = [];
  for (const req of requests) {
    const res = await cache.match(req);
    if (!res) continue;
    const blob = await res.blob();
    const storedName = decodeFilename(res.headers?.get("x-filename") ?? null);
    const type = res.headers?.get("content-type") || blob.type || "image/png";
    const ext = type.split("/")[1]?.split(";")[0] || "png";
    const name = storedName ?? `shared.${ext}`;
    files.push(new File([blob], name, { type }));
  }
  await Promise.all(requests.map((req) => cache.delete(req)));
  return files;
}

/**
 * Wires the import flow to the real API. Parsing stays inline (the user reviews drafts and
 * picks a portfolio); the final write is handed to the shell-level `ImportTasksProvider`
 * via `onSubmit`, which closes the modal (`onClose`) and tracks status in a toast.
 *
 * Inside the "+" overlay it is the import workspace (a file queue that hands off to the review,
 * STRUCTURE-add §C); anywhere else (onboarding's import dialog) the step-by-step flow.
 */
export function ImportFlowClient({
  portfolios,
  defaultPortfolioId,
  onClose,
  entryMode,
  shared,
  onBusyChange,
}: {
  /** In the overlay the depot codes ride along (`depotCode`), so the chips can show them. */
  portfolios: (ImportTargetPortfolio & Pick<SidePortfolio, "depotCode">)[];
  defaultPortfolioId: string;
  onClose?: () => void;
  /** Opened from the share target. Defaults to the URL's `?shared=1` (onboarding); the "+"
   *  overlay passes it, having already dropped the flag from the URL. */
  shared?: boolean;
  /** See `UseImportFlowProps.entryMode` — selects the dropzone's title/hint copy. */
  entryMode?: "screenshot" | "csv" | "file";
  /** The overlay's workspace: true while a file is read or drafts are reviewed. */
  onBusyChange?: (busy: boolean) => void;
}) {
  const shell = useAddShell();
  const client = useImportClient();
  const { run } = useImportTasks();
  const searchParams = useSearchParams();
  const [sharedFiles, setSharedFiles] = useState<File[]>([]);

  // Files shared into the app land here as `?shared=1` (see sw.ts). Pull them from
  // the cache, feed them to the flow, and drop the query param so a refresh doesn't replay.
  useEffect(() => {
    if (!(shared ?? searchParams.get("shared") === "1")) return;
    let active = true;
    void takeSharedFiles().then((files) => {
      if (active && files.length > 0) setSharedFiles(files);
      // Only this param: the rest of the URL is view state (`?add=import` among it), and a
      // shallow write keeps the open overlay's back-to-close history entry.
      syncUrlParams({ shared: null });
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (shell) {
    return (
      <ImportWorkspace
        client={client}
        portfolios={portfolios}
        defaultPortfolioId={defaultPortfolioId}
        initialFiles={sharedFiles}
        onSubmit={run}
        onClose={onClose}
        onBusyChange={onBusyChange}
      />
    );
  }

  return (
    <ImportFlow
      client={client}
      portfolios={portfolios}
      defaultPortfolioId={defaultPortfolioId}
      initialFiles={sharedFiles}
      onSubmit={run}
      onClose={onClose}
      entryMode={entryMode}
    />
  );
}
