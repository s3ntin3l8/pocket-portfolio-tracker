"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Check,
  CircleAlert,
  History,
  Maximize2,
  Minimize2,
  Paperclip,
  RotateCcw,
  Send,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type {
  AssistantAttachment,
  AssistantConversationSummary,
  AssistantStatus,
} from "@portfolio/api-client";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { AssistantMarkdown } from "@/components/assistant/assistant-markdown";
import { suppressNextHistoryBack } from "@/lib/back-to-close-stack";
import { AddExampleChips, AssistantAddIntro } from "@/components/assistant/assistant-add-intro";
import { DraftCard } from "@/components/assistant/assistant-draft-card";
import { DepotQuestionCard } from "@/components/assistant/assistant-depot-question-card";
import { PortfolioPicker, type PickablePortfolio } from "@/components/portfolio-picker";
import type { DepotCode } from "@/lib/holdings-map/depot-code";
import {
  MAX_MESSAGE_CHARS,
  displayText,
  turnParts,
  type ChatTurn,
  type ToolStep,
} from "@/lib/assistant-chat";
import { useAutogrowTextarea } from "@/lib/use-autogrow-textarea";
import type { ComposerAttachments } from "@/lib/use-composer-attachments";
import type { DepotLabel } from "@/components/assistant/use-depot-directory";
import { Link } from "@/i18n/navigation";
import { cn, formatBytes, formatDateTime } from "@/lib/utils";

export interface AssistantChatApi {
  turns: ChatTurn[];
  streaming: boolean;
  /** Starts an answer; `files` are the opt-in documents attached to this turn. */
  send: (text: string, files?: AssistantAttachment[]) => boolean;
  stop: () => void;
  reset: () => void;
  /** The stored conversation is full: new messages are not being saved. */
  conversationFull?: boolean;
  /** Stored conversations; null when the client can't list them. */
  history?: {
    list: () => Promise<AssistantConversationSummary[]>;
    open: (id: string) => Promise<boolean>;
    remove: (id: string) => Promise<boolean>;
  } | null;
}

const SUGGESTIONS = ["overview", "gains", "allocation"] as const;

function StepChip({ step }: { step: ToolStep }) {
  const t = useTranslations("Assistant");
  const label = t.has(`tools.${step.name}`) ? t(`tools.${step.name}`) : step.name;
  return (
    <li
      className={cn(
        "inline-flex items-center gap-1 rounded-pill px-2 py-0.5 text-micro font-medium shadow-[inset_0_0_0_1px_var(--line-strong)]",
        step.status === "failed" ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {step.status === "running" ? (
        <Spinner className="size-3" />
      ) : step.status === "failed" ? (
        <CircleAlert className="size-3" aria-hidden />
      ) : (
        <Check className="size-3" aria-hidden />
      )}
      {label}
    </li>
  );
}

/** What a draft or depot-question card needs from the panel. */
interface CardContext {
  depots?: Map<string, DepotLabel> | null;
  portfolios?: PickablePortfolio[];
  depotCodes?: Map<string, DepotCode>;
  depotDirectoryFailed?: boolean;
  onRetryDepots?: () => void;
  streaming?: boolean;
  latestDepotQuestionTurnId?: string;
  onChooseDepot?: (portfolioId: string, name: string) => void;
  docked?: boolean;
  close?: () => void;
}

function Turn({ turn, cards }: { turn: ChatTurn; cards: CardContext }) {
  const t = useTranslations("Assistant");
  if (turn.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] space-y-1 rounded-box bg-muted px-3.5 py-2.5 text-body text-foreground">
          <p className="whitespace-pre-wrap break-words">{turn.content}</p>
          {turn.attachments && turn.attachments.length > 0 && (
            <ul
              aria-label={t("attachedFiles")}
              className="space-y-0.5 text-body-sm text-muted-foreground"
            >
              {turn.attachments.map((a, i) => (
                <li key={`${a.name}-${i}`} className="flex items-center gap-1 break-all">
                  <Paperclip className="size-3 shrink-0" aria-hidden />
                  {a.name}
                </li>
              ))}
            </ul>
          )}
          {turn.attachments?.some((a) => a.reattach) ? (
            <p className="text-body-sm text-muted-foreground">{t("attachAgain")}</p>
          ) : (
            turn.attachments?.some((a) => a.read) && (
              <p className="text-body-sm text-muted-foreground">{t("attachRead")}</p>
            )
          )}
        </div>
      </div>
    );
  }
  const text = displayText(turn);
  // Still working and nothing on screen says so: no answer text arriving and no step running.
  // That covers the start of a turn and the gap after a step (a finished draft card looks like
  // the end of the turn while the model is still writing its answer).
  // A running step has its own spinner, so then only a progress note is worth a line; and
  // right after a whole message nothing is awaited (see `ChatTurn.settled`).
  const stepRunning = turn.steps.some((s) => s.status === "running");
  const working =
    turn.pending && !turn.streaming && !turn.settled && (!stepRunning || Boolean(turn.progress));
  const stoppedEmpty = turn.stopped && !text && !turn.error;
  return (
    <div className="flex justify-start">
      <div className="w-full min-w-0 space-y-2 text-body">
        {turn.steps.length > 0 && (
          <ul aria-label={t("steps")} className="flex flex-wrap gap-1">
            {turn.steps.map((s) => (
              <StepChip key={s.id} step={s} />
            ))}
          </ul>
        )}
        {turnParts(turn).map((part, i) => {
          // Parts are only ever appended, so a text block's index is a stable key.
          if (part.type === "text")
            return (
              <AssistantMarkdown
                key={i}
                text={part.text}
                docked={cards.docked}
                onLeave={cards.close}
              />
            );
          if (part.type === "depotQuestion") {
            return (
              turn.depotQuestion && (
                <DepotQuestionCard
                  key="depot-question"
                  question={turn.depotQuestion}
                  depots={cards.depots}
                  portfolios={cards.portfolios}
                  depotCodes={cards.depotCodes}
                  directoryFailed={cards.depotDirectoryFailed}
                  onRetry={cards.onRetryDepots}
                  interactive={turn.id === cards.latestDepotQuestionTurnId}
                  disabled={cards.streaming}
                  onChoose={cards.onChooseDepot}
                />
              )
            );
          }
          const d = turn.drafts?.find((x) => x.importId === part.importId);
          return (
            d && (
              <DraftCard
                key={d.importId}
                draft={d}
                depots={cards.depots}
                docked={cards.docked}
                onLeave={cards.close}
              />
            )
          );
        })}
        {/* Below the cards: stopping must not push down one that is already on screen. */}
        {stoppedEmpty && <p className="text-body-sm text-muted-foreground">{t("stopped")}</p>}
        {working && (
          // The progress note is model output: plain text only, never Markdown.
          <p role="status" className="flex items-start gap-2 text-muted-foreground">
            {!stepRunning && <Spinner aria-hidden className="mt-1 size-3.5 shrink-0" />}
            <span className="line-clamp-3 break-words">{turn.progress || t("thinking")}</span>
          </p>
        )}
        {turn.error && (
          <p role="alert" className="text-body-sm text-destructive">
            {t.has(`errors.${turn.error}`) ? t(`errors.${turn.error}`) : t("errors.generic")}
          </p>
        )}
      </div>
    </div>
  );
}

/** Saved conversations (opted-in users): reopen one, or delete it. */
function HistoryPanel({
  history,
  enabled,
  onEnable,
  onOpened,
}: {
  history: NonNullable<AssistantChatApi["history"]>;
  /** Saving is on; when it is off the panel offers to turn it on instead of listing. */
  enabled: boolean;
  onEnable?: () => Promise<boolean>;
  onOpened: () => void;
}) {
  const t = useTranslations("Assistant");
  const locale = useLocale();
  const [items, setItems] = useState<AssistantConversationSummary[] | null>(null);
  const [error, setError] = useState<"load" | "open" | "delete" | null>(null);
  const [enabling, setEnabling] = useState(false);
  const [enableFailed, setEnableFailed] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    history
      .list()
      .then((list) => alive && setItems(list))
      .catch(() => alive && setError("load"));
    return () => {
      alive = false;
    };
  }, [history, enabled]);

  if (!enabled) {
    return (
      <div className="space-y-3">
        <p className="text-body text-muted-foreground">{t("historyOff")}</p>
        {onEnable && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={enabling}
            onClick={async () => {
              setEnabling(true);
              setEnableFailed(false);
              const ok = await onEnable();
              setEnabling(false);
              if (!ok) setEnableFailed(true);
            }}
          >
            {enabling && <Spinner className="size-3.5" />}
            {t("historyEnable")}
          </Button>
        )}
        {enableFailed && (
          <p role="alert" className="text-body-sm text-destructive">
            {t("historyEnableError")}
          </p>
        )}
        <p className="text-body-sm text-muted-foreground">{t("historyNote")}</p>
      </div>
    );
  }
  if (error === "load")
    return (
      <p role="alert" className="text-body-sm text-destructive">
        {t("historyLoadError")}
      </p>
    );
  if (!items) {
    return (
      <p className="flex items-center gap-2 text-body text-muted-foreground">
        <Spinner className="size-3.5" />
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {(error === "open" || error === "delete") && (
        <p role="alert" className="text-body-sm text-destructive">
          {error === "open" ? t("historyOpenError") : t("historyDeleteError")}
        </p>
      )}
      {items.length === 0 ? (
        <p className="text-body text-muted-foreground">{t("historyEmpty")}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-box bg-muted">
          {items.map((c) => (
            <li key={c.id} className="flex items-center gap-1 pr-1">
              <button
                type="button"
                className="min-h-hit min-w-0 flex-1 px-3.5 py-2 text-left transition-colors hover:bg-background/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                onClick={async () => {
                  setError(null);
                  if (await history.open(c.id)) onOpened();
                  else setError("open");
                }}
              >
                <span className="block truncate text-body font-medium">{c.title}</span>
                <span className="block text-body-sm text-muted-foreground">
                  {formatDateTime(c.updatedAt, locale)}
                </span>
                {/* The name is the visible title and date, then the action: an aria-label that
                    replaced them would break "click <what I see>" in voice control. */}
                <span className="sr-only">, {t("historyOpen")}</span>
              </button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("historyDelete", { title: c.title })}
                onClick={async () => {
                  setError(null);
                  if (await history.remove(c.id)) {
                    setItems((list) => list?.filter((x) => x.id !== c.id) ?? null);
                  } else {
                    setError("delete");
                  }
                }}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-body-sm text-muted-foreground">{t("historyNote")}</p>
    </div>
  );
}

/** View state shared by both containers, owned by the host so a resize (dock <-> dialog) keeps it. */
export interface AssistantPanelState {
  chat: AssistantChatApi;
  status: AssistantStatus | null;
  enableHistory?: () => Promise<boolean>;
  /** Saving was turned on from the panel this session (the status is only fetched once). */
  savingEnabled: boolean;
  draft: string;
  setDraft: (draft: string) => void;
  showHistory: boolean;
  setShowHistory: (show: boolean) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** Files waiting in the composer. Absent = the panel has no attachment control. */
  attachments?: ComposerAttachments;
  /** Opened to record a transaction: `portfolioId` is the pinned depot, or null until chosen. */
  intro?: { portfolioId: string | null } | null;
  /** The caller's depots by id (names and codes), once loaded. */
  depots?: Map<string, DepotLabel> | null;
  /** The caller's depots for the add-intent depot chip. */
  portfolios?: PickablePortfolio[];
  /** Depot codes for the add-intent depot chip. */
  depotCodes?: Map<string, DepotCode>;
  /** True when the last depot-directory read failed. */
  depotDirectoryFailed?: boolean;
  /** Retry loading the depot directory. */
  onRetryDepots?: () => void;
  /** Change the pinned depot while the add intent is active. */
  onSelectDepot?: (portfolioId: string) => void;
  /** Choose a depot from an `ask_depot` card (pins scope and sends "Use <name>."). */
  onChooseDepot?: (portfolioId: string, name: string) => void;
  /** The panel is the desktop dock (the page stays usable beside it), not the phone page. */
  docked?: boolean;
  /** Close the panel (the conversation is kept). */
  close?: () => void;
}

/**
 * History / New chat (and, in the dock, expand and close) as one row of identically sized
 * controls, so every icon shares a centre line. Rendered in the mobile header or the dock header.
 */
export function AssistantHeaderActions({
  state,
  onClose,
  expand,
}: {
  state: AssistantPanelState;
  /** Dock only: the mobile header closes with its back arrow. */
  onClose?: () => void;
  /** Dock only, and only where a wide size fits. */
  expand?: { wide: boolean; onToggle: () => void };
}) {
  const t = useTranslations("Assistant");
  const { chat, showHistory, setShowHistory } = state;
  return (
    <div className="flex items-center">
      {chat.history && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-pressed={showHistory}
          aria-label={showHistory ? t("historyBack") : t("history")}
          title={showHistory ? t("historyBack") : t("history")}
          onClick={() => setShowHistory(!showHistory)}
        >
          <History />
        </Button>
      )}
      {chat.turns.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("newChat")}
          title={t("newChat")}
          onClick={() => {
            setShowHistory(false);
            chat.reset();
          }}
        >
          <RotateCcw />
        </Button>
      )}
      {expand && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="max-2xl:hidden"
          aria-pressed={expand.wide}
          aria-label={expand.wide ? t("collapse") : t("expand")}
          onClick={expand.onToggle}
        >
          {expand.wide ? <Minimize2 /> : <Maximize2 />}
        </Button>
      )}
      {onClose && (
        <Button type="button" variant="ghost" size="icon" aria-label={t("close")} onClick={onClose}>
          <X />
        </Button>
      )}
    </div>
  );
}

/**
 * The conversation and its composer, container-agnostic: a flex column that fills whatever
 * bounded-height parent it is given. Content sits against the composer (chat-app convention), so
 * the empty state and short chats are never stranded mid-screen.
 */
export function AssistantPanel({ state }: { state: AssistantPanelState }) {
  const t = useTranslations("Assistant");
  const {
    chat,
    status,
    enableHistory,
    savingEnabled,
    draft,
    setDraft,
    showHistory,
    setShowHistory,
    inputRef,
  } = state;
  const historyOn = Boolean(status?.saveHistory) || savingEnabled;
  const att = state.attachments;
  const capability = status?.attachments;
  const attachmentsOn = capability?.enabled === true && att !== undefined;
  const fileInput = useRef<HTMLInputElement>(null);
  const logScrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);

  useAutogrowTextarea(inputRef, draft, {
    mobileMaxLines: 8,
    desktopMaxLines: 10,
    maxViewportRatio: 0.4,
  });

  // Keep the newest content in view as the answer streams in.
  useEffect(() => {
    pinnedRef.current = true;
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [chat.turns]);

  // Keep the conversation pinned to the end when the composer grows and shrinks the log viewport.
  useEffect(() => {
    const scroller = logScrollRef.current;
    if (!scroller || typeof ResizeObserver !== "function") return;
    let lastHeight = scroller.clientHeight;
    const ro = new ResizeObserver(() => {
      const nextHeight = scroller.clientHeight;
      if (nextHeight !== lastHeight) {
        lastHeight = nextHeight;
        if (pinnedRef.current) {
          endRef.current?.scrollIntoView?.({ block: "end" });
        }
      }
    });
    ro.observe(scroller);
    return () => ro.disconnect();
  }, []);

  const submit = () => {
    if (!draft.trim() || chat.streaming) return;
    // The wire shape only: the chip's size is for display.
    const files = attachmentsOn
      ? att.files.map(({ name, mediaType, data }) => ({ name, mediaType, data }))
      : undefined;
    chat.send(draft, files);
    setDraft("");
    att?.clear();
  };

  const provider = status?.label ?? "";
  const disclosure = status?.local
    ? t(capability?.enabled ? "disclosureLocalAttachments" : "disclosureLocal")
    : t(capability?.enabled ? "disclosureCloudAttachments" : "disclosureCloud", { provider });
  // Off, but the model could read a document: point at the setting instead of a dead end.
  const offerAttachments =
    capability !== undefined && !capability.optedIn && capability.images !== "no";

  const attachHint = offerAttachments ? (
    <p className="text-body-sm text-muted-foreground">
      {t.rich("attachHint", {
        link: (chunks) => (
          <Link
            href="/settings/assistant"
            className="font-medium text-foreground underline underline-offset-4"
          >
            {chunks}
          </Link>
        ),
      })}
    </p>
  ) : null;

  // A missing suggestion key must never render the key path: fall back to the id.
  const suggestionLabel = (key: string) =>
    t.has(`suggestions.${key}`) ? t(`suggestions.${key}`) : key;

  const fillExample = (text: string, openFiles = false) => {
    setDraft(text);
    inputRef.current?.focus();
    if (openFiles && attachmentsOn && att.files.length === 0) {
      fileInput.current?.click();
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={logScrollRef}
        onScroll={() => {
          const el = logScrollRef.current;
          if (!el) return;
          pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 16;
        }}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        <div
          role="log"
          aria-live="polite"
          aria-label={t("conversation")}
          className="mt-auto space-y-3 px-4 py-4 md:px-5"
        >
          {showHistory && chat.history ? (
            <HistoryPanel
              history={chat.history}
              enabled={historyOn}
              onEnable={enableHistory}
              onOpened={() => setShowHistory(false)}
            />
          ) : chat.turns.length === 0 && state.intro ? (
            <AssistantAddIntro
              disclosure={disclosure}
              attachHint={attachHint}
              attachmentsEnabled={attachmentsOn}
              onLeave={
                state.docked
                  ? undefined
                  : () => {
                      suppressNextHistoryBack();
                      state.close?.();
                    }
              }
              onExample={fillExample}
            />
          ) : chat.turns.length === 0 ? (
            <div className="space-y-3">
              <p className="text-body-sm text-muted-foreground">{disclosure}</p>
              <p className="text-body text-muted-foreground">{t("emptyHint")}</p>
              {attachHint}
              <div className="grid justify-items-start gap-2">
                {SUGGESTIONS.map((key) => (
                  <Button
                    key={key}
                    type="button"
                    variant="outline"
                    size="sm"
                    // A question to send, not a command: sentence case, wraps rather than clips.
                    className="h-auto max-w-full whitespace-normal py-2.5 text-left text-body font-normal normal-case tracking-normal"
                    onClick={() => chat.send(suggestionLabel(key))}
                  >
                    {suggestionLabel(key)}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            (() => {
              const latestDepotQuestionTurnId = chat.turns
                .filter((t) => t.depotQuestion && !t.depotQuestion.answered)
                .at(-1)?.id;
              return chat.turns.map((turn) => (
                <Turn
                  key={turn.id}
                  turn={turn}
                  cards={{
                    depots: state.depots,
                    portfolios: state.portfolios,
                    depotCodes: state.depotCodes,
                    depotDirectoryFailed: state.depotDirectoryFailed,
                    onRetryDepots: state.onRetryDepots,
                    streaming: chat.streaming,
                    latestDepotQuestionTurnId,
                    onChooseDepot: state.onChooseDepot,
                    docked: state.docked,
                    close: state.close,
                  }}
                />
              ));
            })()
          )}
          <div ref={endRef} />
        </div>
      </div>
      {chat.conversationFull && !showHistory && (
        <p role="status" className="px-4 pb-2 text-body-sm text-muted-foreground md:px-5">
          {t("historyFull")}
        </p>
      )}
      <div className="shrink-0 border-t border-line bg-card px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:px-5">
        {state.intro && !showHistory && (
          <div className="mb-2 space-y-2">
            {chat.turns.length > 0 && (
              <AddExampleChips compact attachmentsEnabled={attachmentsOn} onExample={fillExample} />
            )}
            {state.portfolios && state.portfolios.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-body-sm text-muted-foreground">{t("addIntro.into")}</span>
                <PortfolioPicker
                  portfolios={state.portfolios}
                  value={state.intro.portfolioId ?? ""}
                  onChange={(id) => state.onSelectDepot?.(id)}
                  ariaLabel={t("addIntro.into")}
                  placeholder={t("addIntro.chooseDepot")}
                  depotCodes={state.depotCodes?.size ? state.depotCodes : undefined}
                  triggerClassName="h-auto min-h-hit max-w-full rounded-pill bg-muted py-1.5 pl-3 pr-3 text-body-sm font-medium shadow-none"
                />
              </div>
            )}
          </div>
        )}
        {attachmentsOn && att.files.length > 0 && (
          <div className="mb-2 space-y-1.5">
            {att.warningOpen && (
              <p role="status" className="text-body-sm text-muted-foreground">
                {t(status?.local ? "attachWarningLocal" : "attachWarning", { provider })}
              </p>
            )}
            <ul aria-label={t("attachedFiles")} className="flex flex-wrap gap-1.5">
              {att.files.map((f, i) => (
                <li
                  key={`${f.name}-${i}`}
                  className="inline-flex min-h-hit max-w-full items-center gap-1.5 rounded-pill pl-3.5 text-body-sm shadow-[inset_0_0_0_1px_var(--line-strong)]"
                >
                  <Paperclip className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{f.name}</span>
                  <span className="shrink-0 tabular text-muted-foreground">
                    {formatBytes(f.size)}
                  </span>
                  <button
                    type="button"
                    onClick={() => att.remove(i)}
                    aria-label={t("removeAttachment", { name: f.name })}
                    className="inline-flex size-hit shrink-0 items-center justify-center rounded-pill hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {attachmentsOn && att.error && (
          <p role="alert" className="mb-2 text-body-sm text-destructive">
            {t.has(`attachErrors.${att.error}`)
              ? t(`attachErrors.${att.error}`)
              : t("attachErrors.read")}
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="flex w-full items-end gap-2"
        >
          {attachmentsOn && (
            <>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                accept={att.accept.join(",")}
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  // Reset so choosing the same file again fires a change.
                  e.target.value = "";
                  if (picked.length > 0) void att.add(picked);
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={t("attach")}
                disabled={att.room <= 0 || chat.streaming}
                onClick={() => fileInput.current?.click()}
              >
                <Paperclip />
              </Button>
            </>
          )}
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            rows={1}
            maxLength={MAX_MESSAGE_CHARS}
            aria-label={t("inputLabel")}
            placeholder={t("placeholder")}
            // Box corners (near a pill at one line, still a box when it grows), an inset
            // `line-strong` outline like every field; 16px on phones so iOS does not zoom.
            className="min-h-hit flex-1 resize-none overscroll-contain touch-pan-y rounded-box bg-transparent px-4 py-2.5 text-base shadow-[inset_0_0_0_1px_var(--line-strong)] placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:text-body"
          />
          {chat.streaming ? (
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={chat.stop}
              aria-label={t("stop")}
            >
              <Square />
            </Button>
          ) : (
            <Button type="submit" size="icon" disabled={!draft.trim()} aria-label={t("send")}>
              <Send />
            </Button>
          )}
        </form>
        <p className="mt-2 text-body-sm text-muted-foreground">{t("disclaimer")}</p>
      </div>
    </div>
  );
}
