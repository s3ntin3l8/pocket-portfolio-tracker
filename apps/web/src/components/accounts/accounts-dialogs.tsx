"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import type { AccountHolder, AccountHolderType, Portfolio } from "@portfolio/api-client";
import { CreateDialog } from "@/components/ui/create-dialog";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ToggleRow } from "@/components/ui/toggle-row";
import { HolderTypeChips } from "@/components/holder-type-chips";
import { BrokerageIcon } from "@/components/brokerage-icon";
import { CURRENCIES } from "@/components/portfolio-form-dialog/constants";
import { useSaveToast } from "@/components/ui/save-toast";
import { useApiClient } from "@/lib/api";
import { KNOWN_BROKERAGES } from "@/lib/brokerages";
import { withOrigin } from "@/lib/accounts/model";
import { useRouter } from "@/i18n/navigation";
import { NEW_PERSON, PersonPicker } from "./person-picker";

type Origin = "settings" | null;
type HolderLite = Pick<AccountHolder, "id" | "name" | "type" | "birthYear">;

const BIRTH_YEAR = /^\d{4}$/;

/**
 * Runs `reset` in the render where `open` turns true, so every opening starts from a clean form
 * (state adjusted while rendering, not in an effect: no extra render with the old values).
 */
function useResetOnOpen(open: boolean, reset: () => void) {
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) reset();
  }
}

/** Add person: name, holder type, birth year for a child. Lands on the new person's page. */
export function AddPersonDialog({
  open,
  onOpenChange,
  origin,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  origin: Origin;
}) {
  const t = useTranslations("Accounts");
  const tf = useTranslations("PortfolioForm");
  const api = useApiClient();
  const router = useRouter();
  const toast = useSaveToast();
  const uid = useId();
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountHolderType>("self");
  const [birthYear, setBirthYear] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useResetOnOpen(open, () => {
    setName("");
    setType("self");
    setBirthYear("");
    setError(null);
  });

  const yearInvalid = type === "child" && birthYear !== "" && !BIRTH_YEAR.test(birthYear);

  async function create() {
    if (!name.trim() || yearInvalid) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createAccountHolder({
        name: name.trim(),
        type,
        birthYear: type === "child" && birthYear ? Number(birthYear) : null,
      });
      // Navigate without closing first: the new page replaces the dialog, and closing would
      // rewrite this page's URL in the same tick as the push.
      toast.done(t("personCreated"));
      router.push(withOrigin(`/accounts/holder/${created.id}`, origin));
    } catch {
      setError(t("couldNotCreate"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CreateDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("addPersonTitle")}
      submitLabel={t("createPerson")}
      busy={busy}
      submitDisabled={!name.trim() || yearInvalid}
      onSubmit={create}
    >
      <p className="text-body-sm text-muted-foreground">{t("addPersonHint")}</p>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <div className="grid gap-1.5">
        <Label htmlFor={`${uid}-name`}>{tf("holderName")}</Label>
        <Input
          id={`${uid}-name`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={tf("accountHolderPlaceholder")}
          required
          autoComplete="off"
        />
      </div>
      <div className="grid gap-1.5">
        <Label id={`${uid}-type`}>{tf("holderType")}</Label>
        <HolderTypeChips value={type} onChange={setType} labelledBy={`${uid}-type`} />
      </div>
      {type === "child" && (
        <div className="grid gap-1.5">
          <Label htmlFor={`${uid}-year`}>{tf("birthYear")}</Label>
          <Input
            id={`${uid}-year`}
            inputMode="numeric"
            value={birthYear}
            onChange={(e) => setBirthYear(e.target.value.trim())}
            placeholder={tf("birthYearPlaceholder")}
            aria-invalid={yearInvalid || undefined}
            aria-describedby={`${uid}-year-hint`}
          />
          <p id={`${uid}-year-hint`} className="text-body-sm text-muted-foreground">
            {yearInvalid ? t("birthYearInvalid") : tf("birthYearHint")}
          </p>
        </div>
      )}
    </CreateDialog>
  );
}

/**
 * Add depot: the person (required, preselected from the entry point), name, broker, base
 * currency and whether cash is part of it. The rest (account number, IBAN, allowance, the
 * broker connection) is set on the depot page it lands on.
 */
export function AddDepotDialog({
  open,
  onOpenChange,
  holders,
  personId,
  defaultCurrency,
  origin,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  holders: readonly HolderLite[];
  /** Preselected person (the "Add depot for …" entry point). */
  personId: string | null;
  defaultCurrency: string;
  origin: Origin;
}) {
  const t = useTranslations("Accounts");
  const tf = useTranslations("PortfolioForm");
  const api = useApiClient();
  const router = useRouter();
  const toast = useSaveToast();
  const uid = useId();
  const initialPerson =
    personId && holders.some((h) => h.id === personId)
      ? personId
      : holders.length === 1
        ? holders[0]!.id
        : holders.length === 0
          ? NEW_PERSON
          : "";
  const [person, setPerson] = useState(initialPerson);
  const [newName, setNewName] = useState("");
  const [name, setName] = useState("");
  const [brokerage, setBrokerage] = useState("");
  const [currency, setCurrency] = useState(defaultCurrency);
  const [cashCounted, setCashCounted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useResetOnOpen(open, () => {
    setPerson(initialPerson);
    setNewName("");
    setName("");
    setBrokerage("");
    setCurrency(defaultCurrency);
    setCashCounted(false);
    setError(null);
  });

  const personReady = person === NEW_PERSON ? newName.trim() !== "" : person !== "";

  async function create() {
    if (!name.trim() || !personReady) return;
    setBusy(true);
    setError(null);
    try {
      let holderId = person;
      if (person === NEW_PERSON) {
        const created = await api.createAccountHolder({
          name: newName.trim(),
          type: holders.length === 0 ? "self" : "other",
        });
        holderId = created.id;
        setPerson(holderId);
      }
      const depot = await api.createPortfolio({
        name: name.trim(),
        baseCurrency: currency,
        accountHolderId: holderId,
        brokerage: brokerage.trim() || null,
        cashCounted,
        allowNegativeCash: false,
        documentRetention: false,
      });
      toast.done(t("depotCreated"));
      router.push(withOrigin(`/accounts/depot/${depot.id}`, origin));
    } catch {
      setError(t("couldNotCreate"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CreateDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("addDepotTitle")}
      submitLabel={t("createDepot")}
      busy={busy}
      submitDisabled={!name.trim() || !personReady}
      onSubmit={create}
    >
      <p className="text-body-sm text-muted-foreground">{t("addDepotHint")}</p>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <PersonPicker
        holders={holders}
        value={person}
        onChange={setPerson}
        newName={newName}
        onNewNameChange={setNewName}
      />
      <div className="grid gap-1.5">
        <Label htmlFor={`${uid}-name`}>{tf("name")}</Label>
        <Input
          id={`${uid}-name`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={tf("brokeragePlaceholder")}
          required
          autoComplete="off"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${uid}-brokerage`}>{tf("brokerage")}</Label>
          <div className="flex items-center gap-2">
            <BrokerageIcon brokerage={brokerage} decorative className="grayscale" />
            <Input
              id={`${uid}-brokerage`}
              value={brokerage}
              onChange={(e) => setBrokerage(e.target.value)}
              list={`${uid}-brokerages`}
              autoComplete="off"
            />
          </div>
          <datalist id={`${uid}-brokerages`}>
            {KNOWN_BROKERAGES.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${uid}-currency`}>{tf("currency")}</Label>
          <Select
            id={`${uid}-currency`}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <ToggleRow
        id={`${uid}-cash`}
        label={tf("cashCounted")}
        hint={tf("cashCountedHint")}
        checked={cashCounted}
        onCheckedChange={setCashCounted}
      />
    </CreateDialog>
  );
}

/** Assign: who owns a depot without a person. Saved with the toast (Undo puts it back). */
export function AssignOwnerDialog({
  open,
  onOpenChange,
  depot,
  holders,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  depot: Pick<Portfolio, "id" | "name"> | null;
  holders: readonly HolderLite[];
}) {
  const t = useTranslations("Accounts");
  const api = useApiClient();
  const router = useRouter();
  const toast = useSaveToast();
  const [person, setPerson] = useState(holders.length === 1 ? holders[0]!.id : "");
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useResetOnOpen(open, () => {
    setPerson(holders.length === 1 ? holders[0]!.id : holders.length === 0 ? NEW_PERSON : "");
    setNewName("");
    setError(null);
  });

  const ready = person === NEW_PERSON ? newName.trim() !== "" : person !== "";

  async function assign() {
    if (!depot || !ready) return;
    setBusy(true);
    setError(null);
    try {
      let holderId = person;
      if (person === NEW_PERSON) {
        const created = await api.createAccountHolder({ name: newName.trim(), type: "other" });
        holderId = created.id;
      }
      await api.updatePortfolio(depot.id, { accountHolderId: holderId });
      onOpenChange(false);
      router.refresh();
      const depotId = depot.id;
      const undo = () => {
        api
          .updatePortfolio(depotId, { accountHolderId: null })
          .then(() => router.refresh())
          .catch(() => toast.failed(undo));
      };
      toast.saved(undo);
    } catch {
      setError(t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CreateDialog
      open={open && depot !== null}
      onOpenChange={onOpenChange}
      title={depot ? t("assignTitle", { name: depot.name }) : t("assign")}
      submitLabel={t("assign")}
      busy={busy}
      submitDisabled={!ready}
      onSubmit={assign}
    >
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <PersonPicker
        holders={holders}
        value={person}
        onChange={setPerson}
        newName={newName}
        onNewNameChange={setNewName}
      />
    </CreateDialog>
  );
}
