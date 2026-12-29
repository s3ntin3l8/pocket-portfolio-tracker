"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { AssistantAttachment, AssistantStatus } from "@portfolio/api-client";
import { AssistantDialog } from "@/components/assistant/assistant-dialog";
import { AssistantDock } from "@/components/assistant/assistant-dock";
import type { AssistantPanelState } from "@/components/assistant/assistant-panel";
import { useApiClient } from "@/lib/api";
import { currentScope } from "@/lib/assistant-chat";
import { useAssistantChat } from "@/lib/use-assistant-chat";
import { useComposerAttachments } from "@/lib/use-composer-attachments";
import { useMediaQuery } from "@/lib/use-media-query";
import { useDepotDirectoryData } from "@/components/assistant/use-depot-directory";

export interface AssistantSeed {
  id: number;
  /** A question to send as soon as the panel opens. */
  text?: string;
  /** Text to leave in the composer, unsent. */
  prefill?: string;
  /** Scope for this conversation, overriding the URL's. */
  scope?: string;
  /** Opened to record a transaction: the empty chat shows the add intro. */
  intent?: "add";
}

const WIDE_KEY = "pocket.assistant.wide";

function readWide(): boolean {
  try {
    return window.localStorage.getItem(WIDE_KEY) === "1";
  } catch {
    return false;
  }
}

/** A seeded open starts typing only on wide screens: on a phone, focusing the composer raises
 *  the keyboard over the suggestions (the dialog leaves focus alone there for the same reason). */
function focusOnWide(ref: RefObject<HTMLTextAreaElement | null>) {
  if (window.matchMedia?.("(min-width: 768px)").matches) ref.current?.focus();
}

/**
 * Owns the conversation (so it survives closing and reopening the panel, and a resize between the
 * phone dialog and the desktop dock) and renders the right container. Loaded lazily the first time
 * the assistant is opened, so none of this, nor the markdown renderer, is in the initial bundle.
 */
export default function AssistantHost({
  open,
  onOpenChange,
  status,
  seed,
  serverScope,
  slot,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: AssistantStatus | null;
  /** A question to send, or text to prefill, as soon as the panel opens. */
  seed: AssistantSeed | null;
  serverScope: string | null;
  /** The shell's dock slot; without one the panel is always the dialog. */
  slot: HTMLElement | null;
}) {
  const client = useApiClient();
  // A hand-off (e.g. from Add transaction) can pin the conversation to one portfolio.
  const scopeOverride = useRef<string | null>(null);
  // Read at send time, so the scope is whatever the user is looking at right now.
  const getScope = useCallback(
    () => scopeOverride.current ?? currentScope(window.location.search, serverScope),
    [serverScope],
  );
  // The composer's files are cleared on send; a refused turn gives them (and the text) back.
  const refused = useRef<(files: AssistantAttachment[], text: string) => void>(undefined);
  const chat = useAssistantChat(client, getScope, (files, text) => refused.current?.(files, text));
  // Files the next request still carries (a failed turn's) count against the API's cap per request.
  const attachments = useComposerAttachments(status?.attachments, chat.sentFiles, chat.sentBytes);
  const restoreFiles = attachments.restore;
  const clearAttachments = attachments.clear;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  useEffect(() => {
    refused.current = (files, text) => {
      restoreFiles(files);
      setDraft((current) => current || text);
    };
  }, [restoreFiles]);
  const [showHistory, setShowHistory] = useState(false);
  const [wide, setWide] = useState(readWide);
  // Kept here (not in the panel) so turning saving on survives a resize between dock and dialog.
  const [savingEnabled, setSavingEnabled] = useState(false);
  // The add intent ("Describe a transaction") belongs to the opening that asked for it, or null
  // for every other opening.
  const [intro, setIntro] = useState<{ portfolioId: string | null } | null>(null);
  const docked = useMediaQuery("(min-width: 768px)") && slot !== null;

  // A seeded question waits for a running answer to finish rather than being dropped; it is
  // marked handled only once a send was actually accepted (so StrictMode can't double-send).
  const handledSeed = useRef(0);
  const { send, streaming } = chat;
  useEffect(() => {
    if (!seed?.text || seed.id === handledSeed.current || streaming) return;
    // Whatever opened the panel states the scope: a question from elsewhere (the gain explainer)
    // must not inherit a hand-off's portfolio pin.
    scopeOverride.current = seed.scope ?? null;
    setIntro(null);
    if (send(seed.text)) handledSeed.current = seed.id;
  }, [seed, send, streaming]);

  // The pin lasts as long as the panel is open, however it was closed (×, Esc, the top-bar button).
  // So does the add intro: the next plain open shows the general suggestions again.
  useEffect(() => {
    if (!open) {
      scopeOverride.current = null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset with the panel's close
      setIntro(null);
    }
  }, [open]);

  // Prefill goes into the composer, never sent: the user completes it.
  const handledPrefill = useRef(0);
  useEffect(() => {
    if (!seed?.prefill || seed.id === handledPrefill.current) return;
    handledPrefill.current = seed.id;
    scopeOverride.current = seed.scope ?? null;
    const prefill = seed.prefill;
    setIntro(
      seed.intent === "add"
        ? { portfolioId: seed.scope?.startsWith("p:") ? seed.scope.slice(2) : null }
        : null,
    );
    setDraft((current) => {
      if (!current.trim()) return prefill;
      return current.startsWith(prefill) ? current : `${prefill}${current}`;
    });
    setShowHistory(false);
    focusOnWide(inputRef);
  }, [seed]);

  // An add-intent or scope-only open (without text or prefill) sets the pin and intro, leaving
  // whatever the user had in the composer untouched.
  const handledOpen = useRef(0);
  useEffect(() => {
    if (!seed || seed.text || seed.prefill || (!seed.scope && !seed.intent)) return;
    if (seed.id === handledOpen.current) return;
    handledOpen.current = seed.id;
    scopeOverride.current = seed.scope ?? null;
    setIntro(
      seed.intent === "add"
        ? { portfolioId: seed.scope?.startsWith("p:") ? seed.scope.slice(2) : null }
        : null,
    );
    if (seed.intent === "add") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync history view with open seed
      setShowHistory(false);
      focusOnWide(inputRef);
    }
  }, [seed]);

  const enableHistory = useCallback(async () => {
    try {
      await client.putPreferences({ assistantSaveHistory: true });
      setSavingEnabled(true);
      return true;
    } catch {
      return false;
    }
  }, [client]);

  const close = onOpenChange;

  // Stable between renders: the History list refetches whenever this object changes. A reopened
  // conversation is not about the portfolio a hand-off pinned, so opening one drops the pin.
  const sourceHistory = chat.history;
  const history = useMemo(
    () =>
      sourceHistory
        ? {
            ...sourceHistory,
            open: async (id: string) => {
              const ok = await sourceHistory.open(id);
              if (ok) {
                scopeOverride.current = null;
                setIntro(null);
              }
              return ok;
            },
          }
        : sourceHistory,
    [sourceHistory],
  );

  const depotIds = chat.turns.flatMap((turn) => [
    ...(turn.drafts?.flatMap((d) =>
      d.status !== "deleted" && d.portfolioId ? [d.portfolioId] : [],
    ) ?? []),
    ...(turn.depotQuestion?.portfolios.map((p) => p.id) ?? []),
  ]);
  if (intro?.portfolioId) depotIds.push(intro.portfolioId);
  const {
    depots,
    portfolios,
    codes,
    failed: depotDirectoryFailed,
    retry: retryDepots,
  } = useDepotDirectoryData(client, depotIds, intro !== null);

  useEffect(() => {
    if (!intro?.portfolioId || portfolios.length === 0) return;
    if (portfolios.some((p) => p.id === intro.portfolioId)) return;
    scopeOverride.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- drop a stale pin once the depot list confirms it no longer exists
    setIntro((prev) => (prev ? { ...prev, portfolioId: null } : prev));
  }, [intro?.portfolioId, portfolios]);

  const selectDepot = useCallback((portfolioId: string) => {
    scopeOverride.current = `p:${portfolioId}`;
    setIntro((prev) => (prev ? { ...prev, portfolioId } : { portfolioId }));
  }, []);

  const chooseDepot = useCallback(
    (portfolioId: string, name: string) => {
      scopeOverride.current = `p:${portfolioId}`;
      setIntro((prev) => (prev ? { ...prev, portfolioId } : prev));
      send(`Use ${name}.`, undefined, { depotChoice: { portfolioId, name } });
    },
    [send],
  );

  const state: AssistantPanelState = {
    chat: {
      ...chat,
      reset: () => {
        scopeOverride.current = null;
        setIntro(null);
        setDraft("");
        clearAttachments();
        chat.reset();
      },
      history,
    },
    status,
    enableHistory,
    savingEnabled,
    draft,
    setDraft,
    showHistory,
    setShowHistory,
    inputRef,
    attachments,
    intro,
    depots,
    portfolios,
    depotCodes: codes,
    depotDirectoryFailed,
    onRetryDepots: retryDepots,
    onSelectDepot: selectDepot,
    onChooseDepot: chooseDepot,
    docked,
    close: () => close(false),
  };

  if (docked) {
    return open
      ? createPortal(
          <AssistantDock
            state={state}
            onClose={() => close(false)}
            wide={wide}
            onToggleWide={() => {
              const next = !wide;
              setWide(next);
              try {
                window.localStorage.setItem(WIDE_KEY, next ? "1" : "0");
              } catch {
                // Private mode: the preference just doesn't persist.
              }
            }}
          />,
          slot,
        )
      : null;
  }
  return <AssistantDialog open={open} onOpenChange={close} state={state} />;
}
