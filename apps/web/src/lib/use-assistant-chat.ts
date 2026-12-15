"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, type ApiClient, type AssistantAttachment } from "@portfolio/api-client";
import { onImportChanged } from "@/lib/import-events";
import {
  applyEvent,
  withImportStatus,
  markDepotQuestionsAnswered,
  ATTACHMENT_REFUSALS,
  errorKeyFor,
  settleTurn,
  splitAttachmentMarkers,
  storedDrafts,
  MAX_MESSAGE_CHARS,
  toRequestMessages,
  type ChatTurn,
} from "@/lib/assistant-chat";

type ChatClient = Pick<ApiClient, "streamAssistantChat"> &
  Partial<
    Pick<
      ApiClient,
      | "listAssistantConversations"
      | "getAssistantConversation"
      | "deleteAssistantConversation"
      | "getImport"
    >
  >;

let nextId = 0;
const newId = () => `t${++nextId}`;

/**
 * Chat state for the assistant panel. The conversation lives in memory; only users who opted in
 * to history also have it stored server-side (the stream then reports its `conversation` id, which
 * later sends carry so the turn is appended to it). `send` streams one answer, `stop` cancels it — the abort travels through the
 * proxy to the API, which stops the model call. Turns are kept in a ref so a send always sees
 * the latest history regardless of render timing.
 *
 * Attached documents (opt-in) are sent once, with the turn they were attached to: they are held
 * in memory until that turn is answered, and later turns carry the file names instead. They are
 * dropped by `reset` and a reload, and are never put in the turn list, the URL or any storage; a
 * reopened conversation only knows the file names.
 */
export function useAssistantChat(
  client: ChatClient,
  getScope: () => string,
  /** Called when the API refused the documents of a turn, so the composer can take them back. */
  onRefused?: (files: AssistantAttachment[], text: string) => void,
) {
  const refusedRef = useRef(onRefused);
  useEffect(() => {
    refusedRef.current = onRefused;
  }, [onRefused]);
  const turnsRef = useRef<ChatTurn[]>([]);
  /**
   * The bytes of attached documents by user turn id, until that turn has been answered: a file
   * is sent once. Memory only: never persisted.
   */
  const filesRef = useRef<Map<string, AssistantAttachment[]>>(new Map());
  const abortRef = useRef<AbortController | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [streaming, setStreaming] = useState(false);
  const conversationRef = useRef<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  /** The stored conversation is full: new messages are no longer being saved. */
  const [conversationFull, setConversationFull] = useState(false);

  const setConversation = useCallback((id: string | null, full = false) => {
    conversationRef.current = id;
    setConversationId(id);
    setConversationFull(full);
  }, []);

  /** Files the next request still carries: those of a turn that was sent but not answered. */
  const [sentFiles, setSentFiles] = useState(0);
  /** Their size together, in bytes: they count against the request's combined limit too. */
  const [sentBytes, setSentBytes] = useState(0);

  const commit = useCallback((next: ChatTurn[]) => {
    turnsRef.current = next;
    setTurns(next);
    const carried = toRequestMessages(next, filesRef.current).flatMap((m) => m.attachments ?? []);
    setSentFiles(carried.length);
    setSentBytes(carried.reduce((n, f) => n + Math.floor((f.data.length * 3) / 4), 0));
  }, []);

  const patchLast = useCallback(
    (fn: (t: ChatTurn) => ChatTurn) => {
      const list = turnsRef.current;
      if (list.length === 0) return;
      commit([...list.slice(0, -1), fn(list[list.length - 1]!)]);
    },
    [commit],
  );

  // A draft card shows what the stored import said when it was proposed. When something else
  // closes that import (By hand, "Edit by hand"), read it again rather than guess how it ended.
  useEffect(
    () =>
      onImportChanged((importId) => {
        const holds = (t: ChatTurn) => t.drafts?.some((d) => d.importId === importId);
        if (!client.getImport || !turnsRef.current.some(holds)) return;
        void client.getImport(importId).then(
          ({ status, hasDraft, hasBooked }) =>
            commit(
              withImportStatus(
                turnsRef.current,
                importId,
                status === "confirmed" && hasDraft
                  ? "draft"
                  : status === "confirmed" && hasBooked === false
                    ? "discarded"
                    : status,
              ),
            ),
          (err: unknown) => {
            // Cleared since: the card says so. Any other failure keeps what it showed.
            if (err instanceof ApiError && err.status === 404) {
              commit(withImportStatus(turnsRef.current, importId, "deleted"));
            }
          },
        );
      }),
    [client, commit],
  );

  /** Starts an answer; returns false (and does nothing) when one is already streaming. */
  const send = useCallback(
    (
      raw: string,
      files: AssistantAttachment[] = [],
      opts?: { depotChoice?: { portfolioId: string; name: string } },
    ): boolean => {
      const text = raw.trim().slice(0, MAX_MESSAGE_CHARS);
      if (!text || abortRef.current) return false;

      const userTurn: ChatTurn = {
        id: newId(),
        role: "user",
        content: text,
        steps: [],
        ...(files.length ? { attachments: files.map((f) => ({ name: f.name })) } : {}),
      };
      if (files.length) filesRef.current.set(userTurn.id, files);
      const history = [
        ...markDepotQuestionsAnswered(turnsRef.current, opts?.depotChoice),
        userTurn,
      ];
      const request = toRequestMessages(history, filesRef.current);
      commit([
        ...history,
        { id: newId(), role: "assistant", content: "", steps: [], pending: true },
      ]);

      const ac = new AbortController();
      abortRef.current = ac;
      setStreaming(true);
      // `abortRef.current !== ac` means this send was superseded (New chat, then a new
      // question): its late events must not touch the new conversation or its controller.
      const current = () => abortRef.current === ac;
      void (async () => {
        let sawDone = false;
        try {
          for await (const event of client.streamAssistantChat(
            {
              messages: request,
              scope: getScope(),
              ...(conversationRef.current ? { conversationId: conversationRef.current } : {}),
            },
            { signal: ac.signal },
          )) {
            if (!current()) break;
            if (event.type === "done") sawDone = true;
            if (event.type === "conversation") setConversation(event.id, !event.saved);
            patchLast((t) => applyEvent(t, event));
          }
          // A stream that ends without `done` or an error was cut off; one that ends with
          // nothing to show would otherwise leave an empty bubble.
          if (current() && !ac.signal.aborted) {
            // Answered: the model has read every file this request carried (this turn's, and
            // those of an earlier turn that failed), so later turns name them instead of
            // resending them. A turn that fails keeps its files for the retry.
            const last = turnsRef.current.at(-1);
            if (sawDone && last && !last.error && last.content) {
              const read = new Set(filesRef.current.keys());
              filesRef.current.clear();
              // Say so on the turn: its chips would otherwise look like files still at hand.
              commit(
                turnsRef.current.map((t) =>
                  read.has(t.id) && t.attachments
                    ? { ...t, attachments: t.attachments.map((a) => ({ ...a, read: true })) }
                    : t,
                ),
              );
            }
            patchLast((t) =>
              t.error
                ? t
                : !sawDone
                  ? { ...t, error: "interrupted" }
                  : t.content
                    ? t
                    : { ...t, error: "empty" },
            );
          }
        } catch (err) {
          if (!ac.signal.aborted && current()) {
            const key = errorKeyFor(err);
            if (files.length > 0 && ATTACHMENT_REFUSALS.has(key)) {
              // Refused before anything was read: hand the files back for a retry or a removal,
              // and don't show them as sent.
              filesRef.current.delete(userTurn.id);
              commit(
                turnsRef.current.map((t) =>
                  t.id === userTurn.id ? { ...t, attachments: undefined } : t,
                ),
              );
              refusedRef.current?.(files, text);
            }
            patchLast((t) => ({ ...t, error: key }));
          }
        } finally {
          if (current()) {
            // A Stop that lands after the answer already finished is not a stopped answer.
            const stopped = ac.signal.aborted && !sawDone;
            abortRef.current = null;
            setStreaming(false);
            patchLast((t) => ({
              ...settleTurn(t),
              pending: false,
              ...(stopped ? { stopped: true } : {}),
            }));
          }
        }
      })();
      return true;
    },
    [client, commit, getScope, patchLast, setConversation],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setConversation(null);
    filesRef.current.clear();
    commit([]);
  }, [commit, setConversation]);

  /** Stored conversations (only meaningful for users who opted in). */
  // Stable across renders: the panel refetches its list whenever this changes.
  const history = useMemo(
    () =>
      client.listAssistantConversations
        ? {
            list: async () => (await client.listAssistantConversations!()).conversations,
            open: async (id: string): Promise<boolean> => {
              try {
                const conv = await client.getAssistantConversation!(id);
                abortRef.current?.abort();
                abortRef.current = null;
                setStreaming(false);
                // A stored file is only a `📎 name` marker: show the name, flag it for re-attaching.
                filesRef.current.clear();
                commit(
                  conv.messages.map((m) => ({
                    id: newId(),
                    role: m.role,
                    steps: [],
                    ...(m.role === "user"
                      ? splitAttachmentMarkers(m.content)
                      : { content: m.content, drafts: storedDrafts(m.drafts) }),
                  })),
                );
                setConversation(conv.id);
                return true;
              } catch {
                return false;
              }
            },
            remove: async (id: string): Promise<boolean> => {
              try {
                await client.deleteAssistantConversation!(id);
                if (conversationRef.current === id) setConversation(null);
                return true;
              } catch {
                return false;
              }
            },
          }
        : null,
    [client, commit, setConversation],
  );

  // Leaving the app shell cancels any in-flight answer. React StrictMode (dev) unmounts and
  // remounts immediately, which must not kill a request started on mount (e.g. a seeded
  // "Explain" question) — so only abort if we are still unmounted after the remount window.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      setTimeout(() => {
        if (!mountedRef.current) abortRef.current?.abort();
      }, 0);
    };
  }, []);

  return {
    turns,
    streaming,
    sentFiles,
    sentBytes,
    send,
    stop,
    reset,
    conversationId,
    conversationFull,
    history,
  };
}
