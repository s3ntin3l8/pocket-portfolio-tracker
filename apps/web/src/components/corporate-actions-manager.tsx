"use client";

import { ChevronRight, Check, Pencil, Trash2, X } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import type { CorporateAction } from "@portfolio/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Dialog } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { useCorporateActions } from "./corporate-actions/use-corporate-actions";
import { CaSheetContent } from "./corporate-actions/ca-sheet-content";

export function CorporateActionsManager({
  items: initial,
  isAdmin = false,
}: {
  items: CorporateAction[];
  isAdmin?: boolean;
}) {
  const ca = useCorporateActions({ items: initial, isAdmin });

  if (ca.items.length === 0) {
    return <p className="text-body-sm text-muted-foreground">{ca.t("noCorporateActions")}</p>;
  }

  // Columns from a 20rem box (the corporate-actions box beside lots and income), two-line rows
  // below: a container query, so the box's own width decides, not the window's.
  return (
    <div className="@container">
      <div className="hidden @min-[20rem]:block">
        <Table caption={ca.tc("actionsTable")}>
          <TableHeader>
            <TableRow>
              <SortableTableHead
                colKey="type"
                sortKey={ca.sortKey}
                sortDir={ca.sortDir}
                onToggle={ca.toggleSort}
              >
                {ca.tc("type")}
              </SortableTableHead>
              <SortableTableHead
                colKey="ratio"
                sortKey={ca.sortKey}
                sortDir={ca.sortDir}
                onToggle={ca.toggleSort}
              >
                {ca.tc("ratio")}
              </SortableTableHead>
              <SortableTableHead
                colKey="exDate"
                sortKey={ca.sortKey}
                sortDir={ca.sortDir}
                onToggle={ca.toggleSort}
              >
                {ca.tc("exDate")}
              </SortableTableHead>
              {ca.isAdmin && (
                <TableCell className="h-10 px-3 text-left align-middle text-body-sm font-medium text-muted-foreground">
                  <span className="sr-only">{ca.tc("edit")}</span>
                </TableCell>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {ca.sorted.map((c: CorporateAction) =>
              ca.editingId === c.id ? (
                <TableRow key={c.id}>
                  <TableCell colSpan={ca.isAdmin ? 4 : 3}>
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="space-y-1">
                        <span className="text-body-sm text-muted-foreground">{ca.tc("type")}</span>
                        <Select
                          aria-label={ca.tc("type")}
                          value={ca.type}
                          onChange={(e) =>
                            ca.setType(e.target.value as "split" | "bonus" | "rights")
                          }
                        >
                          {ca.TYPES.map((ty: string) => (
                            <option key={ty} value={ty}>
                              {ca.tt(ty)}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <span className="text-body-sm text-muted-foreground">{ca.tc("ratio")}</span>
                        <Input
                          aria-label={ca.tc("ratio")}
                          inputMode="decimal"
                          className="w-24"
                          value={ca.ratio}
                          onChange={(e) => ca.setRatio(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="text-body-sm text-muted-foreground">
                          {ca.tc("exDate")}
                        </span>
                        <DatePicker
                          label={ca.tc("exDate")}
                          className="w-40"
                          value={ca.exDate}
                          onChange={(e) => ca.setExDate(e.target.value)}
                        />
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={ca.tc("save")}
                          disabled={ca.busy}
                          onClick={() => ca.save(c.id)}
                        >
                          {ca.busy ? <Spinner size="sm" /> : <Check className="size-4" />}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={ca.tc("cancel")}
                          disabled={ca.busy}
                          onClick={() => ca.setEditingId(null)}
                        >
                          <X className="size-4" />
                        </Button>
                      </div>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                <TableRow key={c.id}>
                  <TableCell>
                    <Badge variant="outline">{ca.tt(c.type)}</Badge>
                  </TableCell>
                  <TableCell className="tabular text-muted-foreground">{c.ratio}</TableCell>
                  <TableCell className="tabular text-muted-foreground">
                    {ca.df.format(new Date(c.exDate))}
                  </TableCell>
                  {ca.isAdmin && (
                    <TableCell className="text-right">
                      {ca.confirmId === c.id ? (
                        <span className="flex items-center justify-end gap-1">
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={ca.busy}
                            onClick={() => ca.remove(c.id)}
                          >
                            {ca.busy && <Spinner size="xs" />}
                            {ca.tc("delete")}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={ca.busy}
                            onClick={() => ca.setConfirmId(null)}
                          >
                            {ca.tc("cancel")}
                          </Button>
                        </span>
                      ) : (
                        <span className="flex items-center justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={ca.tc("edit")}
                            onClick={() => ca.beginEdit(c)}
                          >
                            <Pencil className="size-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={ca.tc("delete")}
                            onClick={() => {
                              ca.setEditingId(null);
                              ca.setConfirmId(c.id);
                            }}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </span>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ),
            )}
          </TableBody>
        </Table>
      </div>

      <div className="grid @min-[20rem]:hidden">
        {ca.sorted.map((c: CorporateAction) => (
          <div
            key={c.id}
            {...(ca.isAdmin
              ? {
                  role: "button" as const,
                  tabIndex: 0,
                  className:
                    "flex min-h-hit cursor-pointer items-center justify-between gap-3 border-t border-line py-2 first:border-t-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  onClick: () => ca.openSheet(c),
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      ca.openSheet(c);
                    }
                  },
                }
              : {
                  className:
                    "flex min-h-hit items-center justify-between gap-3 border-t border-line py-2 first:border-t-0",
                })}
          >
            <div>
              <Badge variant="outline">{ca.tt(c.type)}</Badge>
              <div className="tabular mt-1 text-body-sm text-muted-foreground">
                {c.ratio} · {ca.df.format(new Date(c.exDate))}
              </div>
            </div>
            {ca.isAdmin && <ChevronRight className="size-5 shrink-0 text-muted-foreground" />}
          </div>
        ))}
      </div>

      {ca.isAdmin && (
        <Dialog
          open={ca.sheetCa !== null}
          onOpenChange={(o) => {
            if (!o) ca.closeSheet();
          }}
        >
          <CaSheetContent
            ca={ca.sheetCa}
            type={ca.type}
            onTypeChange={(v) => ca.setType(v as "split" | "bonus" | "rights")}
            ratio={ca.ratio}
            onRatioChange={ca.setRatio}
            exDate={ca.exDate}
            onExDateChange={ca.setExDate}
            busy={ca.busy}
            confirmDelete={ca.confirmDelete}
            onConfirmDeleteChange={ca.setConfirmDelete}
            onClose={ca.closeSheet}
            onSave={ca.save}
            onDelete={ca.remove}
            TYPES={ca.TYPES}
            tc={ca.tc}
            tt={ca.tt}
          />
        </Dialog>
      )}
    </div>
  );
}
