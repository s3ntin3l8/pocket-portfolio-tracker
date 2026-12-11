"use client";

import { useId } from "react";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import type { AccountHolder } from "@portfolio/api-client";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { holderTypeKey } from "./format";

/** The value of the "Add a person" choice: a new person named in place. */
export const NEW_PERSON = "__new__";

/**
 * The person choice of Add depot and Assign: one option card per person (a real radio group),
 * and "Add a person", which opens a name field in place. Required: nothing is chosen until the
 * user picks, unless the caller preselects.
 */
export function PersonPicker({
  holders,
  value,
  onChange,
  newName,
  onNewNameChange,
  required = true,
}: {
  holders: readonly Pick<AccountHolder, "id" | "name" | "type" | "birthYear">[];
  value: string;
  onChange: (value: string) => void;
  newName: string;
  onNewNameChange: (name: string) => void;
  required?: boolean;
}) {
  const t = useTranslations("Accounts");
  const tf = useTranslations("PortfolioForm");
  const uid = useId();
  const name = `${uid}-person`;
  const card =
    "relative flex min-h-hit cursor-pointer items-center gap-3 rounded-box px-3.5 py-2.5 shadow-[inset_0_0_0_1px_var(--line-strong)] transition-colors hover:bg-row-hover has-[:checked]:shadow-[inset_0_0_0_2px_var(--foreground)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring";
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 flex items-baseline gap-2 text-body-sm font-medium">
        {t("person")}
        {required && <span className="font-normal text-muted-foreground">{t("required")}</span>}
      </legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {holders.map((h) => (
          <label key={h.id} className={card}>
            <input
              type="radio"
              name={name}
              value={h.id}
              checked={value === h.id}
              onChange={() => onChange(h.id)}
              required={required}
              className="size-4 shrink-0 accent-foreground"
            />
            <span className="grid min-w-0">
              <span className="truncate font-medium">{h.name}</span>
              <span className="truncate text-body-sm text-muted-foreground">
                {h.type === "child" && h.birthYear != null
                  ? t("childBorn", { type: tf(holderTypeKey(h.type)), year: h.birthYear })
                  : tf(holderTypeKey(h.type))}
              </span>
            </span>
          </label>
        ))}
        <label className={cn(card, value !== NEW_PERSON && "text-muted-foreground")}>
          <input
            type="radio"
            name={name}
            value={NEW_PERSON}
            checked={value === NEW_PERSON}
            onChange={() => onChange(NEW_PERSON)}
            required={required}
            className="sr-only"
          />
          <Plus aria-hidden className="size-4 shrink-0" />
          <span className="font-medium text-foreground">{t("addAPerson")}</span>
        </label>
      </div>
      {value === NEW_PERSON && (
        <div className="grid gap-1.5">
          <label htmlFor={`${uid}-new-name`} className="text-body-sm font-medium">
            {t("newPersonName")}
          </label>
          <Input
            id={`${uid}-new-name`}
            value={newName}
            onChange={(e) => onNewNameChange(e.target.value)}
            autoFocus
            required
            autoComplete="off"
          />
        </div>
      )}
    </fieldset>
  );
}
