"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  DndContext,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, ChevronUp, GripVertical } from "lucide-react";
import { useTranslations } from "next-intl";
import { useApiClient } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import type { AccountsModel } from "@/lib/accounts/model";
import { cn } from "@/lib/utils";

/** The order a list is shown in: the saved one, unless a move is pending or just saved. */
type Override = { holders: string[] | null; depots: Record<string, string[]> };

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);
/** An override only counts while it holds exactly the ids the server lists (none added/removed). */
const isPermutation = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

export interface ReorderApi {
  active: boolean;
  /** Holder ids in the order shown. */
  holderIds: string[];
  /** A holder's depot ids in the order shown. */
  depotIds: (holderId: string) => string[];
  /** Moves a holder to a new index; saves at once. */
  moveHolder: (holderId: string, to: number) => void;
  /** Moves a depot to a new index within its holder; saves at once. */
  moveDepot: (holderId: string, depotId: string, to: number) => void;
  /** The last move's position, for the `aria-live` region. */
  announcement: string;
  error: string | null;
}

/**
 * Reorder mode of the Accounts page. Every move is optimistic and saved at once (the whole new
 * order of that one list); a failed save puts the list back and says so. Saves run one after the
 * other so a late answer never overwrites a newer order. Order is display only.
 */
export function useAccountsReorder(model: AccountsModel, active: boolean): ReorderApi {
  const t = useTranslations("Accounts");
  const api = useApiClient();
  const router = useRouter();
  const [override, setOverride] = useState<Override>({ holders: null, depots: {} });
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  // The newest order moved to, per list: a failed save only rolls back while it is still this one.
  const latest = useRef<Record<string, string[]>>({});

  const serverHolders = model.people.map((p) => p.holder.id);
  const serverDepots = (holderId: string) =>
    model.people.find((p) => p.holder.id === holderId)?.depots.map((d) => d.portfolio.id) ?? [];

  const holderIds =
    override.holders && isPermutation(override.holders, serverHolders)
      ? override.holders
      : serverHolders;
  const depotIds = (holderId: string) => {
    const saved = serverDepots(holderId);
    const local = override.depots[holderId];
    return local && isPermutation(local, saved) ? local : saved;
  };

  // Once the server's list matches what was moved to, the override has done its job (adjusted
  // while rendering, keyed on the serialized server order).
  const serverKey = JSON.stringify([
    serverHolders,
    model.people.map((p) => p.depots.map((d) => d.portfolio.id)),
  ]);
  const [seenServerKey, setSeenServerKey] = useState(serverKey);
  if (seenServerKey !== serverKey) {
    setSeenServerKey(serverKey);
    const holdersDone = override.holders !== null && sameIds(override.holders, serverHolders);
    const depotsDone = Object.keys(override.depots).filter((h) =>
      sameIds(override.depots[h], serverDepots(h)),
    );
    if (holdersDone || depotsDone.length > 0) {
      const depots = { ...override.depots };
      for (const h of depotsDone) delete depots[h];
      setOverride({ holders: holdersDone ? null : override.holders, depots });
    }
  }

  const commit = useCallback(
    (
      list: { kind: "holders" } | { kind: "depots"; holderId: string },
      next: string[],
      moved: { name: string; to: number },
    ) => {
      const key = list.kind === "holders" ? "holders" : list.holderId;
      latest.current[key] = next;
      setError(null);
      setOverride((o) =>
        list.kind === "holders"
          ? { ...o, holders: next }
          : { ...o, depots: { ...o.depots, [list.holderId]: next } },
      );
      setAnnouncement(
        t("reorder.moved", { name: moved.name, position: moved.to + 1, total: next.length }),
      );
      const save = async () => {
        try {
          if (list.kind === "holders") await api.reorderAccountHolders(next);
          else await api.reorderHolderPortfolios(list.holderId, next);
          router.refresh();
        } catch {
          // A newer move replaced this one: it saves the whole order itself, so leave it be.
          if (latest.current[key] !== next) return;
          // Back to what the server lists (never to an unsaved in-between order).
          delete latest.current[key];
          setOverride((o) => {
            if (list.kind === "holders") return { ...o, holders: null };
            const depots = { ...o.depots };
            delete depots[list.holderId];
            return { ...o, depots };
          });
          setAnnouncement("");
          setError(t("reorder.failed"));
        }
      };
      queue.current = queue.current.then(save);
    },
    [api, router, t],
  );

  const nameOfHolder = (id: string) =>
    model.people.find((p) => p.holder.id === id)?.holder.name ?? "";
  const nameOfDepot = (holderId: string, id: string) =>
    model.people.find((p) => p.holder.id === holderId)?.depots.find((d) => d.portfolio.id === id)
      ?.portfolio.name ?? "";

  const moveHolder = (holderId: string, to: number) => {
    const prev = holderIds;
    const from = prev.indexOf(holderId);
    if (from < 0 || to < 0 || to >= prev.length || from === to) return;
    commit({ kind: "holders" }, arrayMove(prev, from, to), {
      name: nameOfHolder(holderId),
      to,
    });
  };
  const moveDepot = (holderId: string, depotId: string, to: number) => {
    const prev = depotIds(holderId);
    const from = prev.indexOf(depotId);
    if (from < 0 || to < 0 || to >= prev.length || from === to) return;
    commit({ kind: "depots", holderId }, arrayMove(prev, from, to), {
      name: nameOfDepot(holderId, depotId),
      to,
    });
  };

  // Leaving the mode drops the message; the order itself stays until the server shows it.
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) {
      setError(null);
      setAnnouncement("");
    }
  }

  return { active, holderIds, depotIds, moveHolder, moveDepot, announcement, error };
}

/** `prefers-reduced-motion`: rows swap without an animation. */
function usePrefersReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/** A drag moves a row up and down only. */
const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });
/** Over nothing → no target, so a drop outside the list changes nothing. */
const withinList: CollisionDetection = (args) => pointerWithin(args);

/** One sortable list (the holders, or one holder's depots): a drag ends in `onMove(id, toIndex)`. */
export function ReorderList({
  ids,
  onMove,
  children,
}: {
  ids: string[];
  onMove: (id: string, to: number) => void;
  children: React.ReactNode;
}) {
  // Touch drags start from the handle only, after a few px, so the page still scrolls elsewhere.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const to = ids.indexOf(String(over.id));
    if (to >= 0) onMove(String(active.id), to);
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={withinList}
      modifiers={[verticalOnly]}
      onDragEnd={onDragEnd}
      autoScroll
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

type HandleProps = Pick<ReturnType<typeof useSortable>, "attributes" | "listeners">;

/** A sortable row. The render prop gets the drag handle's props for `MoveControls`. */
export function ReorderRow({
  id,
  as: Tag = "div",
  className,
  children,
}: {
  id: string;
  as?: "div" | "li";
  className?: string;
  children: (handle: HandleProps) => React.ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  return (
    <Tag
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition: reduced ? undefined : transition,
      }}
      className={cn(className, isDragging && "relative z-10 rounded-tile bg-card shadow-modal")}
    >
      {children({ attributes, listeners })}
    </Tag>
  );
}

const BUTTON =
  "inline-flex size-hit shrink-0 items-center justify-center rounded-tile text-muted-foreground outline-offset-2 hover:bg-row-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40";

/**
 * Move up / Move down (always), and a drag handle (coarse pointers). 44 px targets, named for the
 * row. After a move the row is re-rendered in its new place, so focus is put back on the button
 * that was used (or its twin when that one is now disabled at an end).
 */
export function MoveControls({
  name,
  index,
  total,
  onMove,
  handle,
}: {
  name: string;
  index: number;
  total: number;
  onMove: (to: number) => void;
  handle: HandleProps;
}) {
  const t = useTranslations("Accounts");
  const lastUsed = useRef<"up" | "down" | null>(null);
  const upRef = useRef<HTMLButtonElement>(null);
  const downRef = useRef<HTMLButtonElement>(null);
  // After a move: refocus the used button, or the other one when the used one is now disabled.
  useEffect(() => {
    const used = lastUsed.current;
    if (!used) return;
    const primary = used === "up" ? upRef.current : downRef.current;
    const other = used === "up" ? downRef.current : upRef.current;
    (primary && !primary.disabled ? primary : other)?.focus();
    lastUsed.current = null;
  }, [index]);
  return (
    <div className="flex shrink-0 items-center self-end">
      <button
        ref={upRef}
        type="button"
        className={BUTTON}
        disabled={index === 0}
        aria-label={t("reorder.moveUp", { name })}
        onClick={() => {
          lastUsed.current = "up";
          onMove(index - 1);
        }}
      >
        <ChevronUp aria-hidden className="size-4" />
      </button>
      <button
        ref={downRef}
        type="button"
        className={BUTTON}
        disabled={index === total - 1}
        aria-label={t("reorder.moveDown", { name })}
        onClick={() => {
          lastUsed.current = "down";
          onMove(index + 1);
        }}
      >
        <ChevronDown aria-hidden className="size-4" />
      </button>
      {/* Touch: drag by this handle. `touch-action: none` on the handle only. */}
      <button
        type="button"
        {...handle.attributes}
        {...handle.listeners}
        tabIndex={-1}
        aria-label={t("reorder.drag", { name })}
        className={cn(BUTTON, "hidden touch-none cursor-grab pointer-coarse:inline-flex")}
      >
        <GripVertical aria-hidden className="size-4" />
      </button>
    </div>
  );
}
