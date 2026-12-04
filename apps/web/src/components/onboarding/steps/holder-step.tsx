import { Input } from "@/components/ui/input";
import { FieldLabel, FieldError, GLASS_INPUT } from "./field";

export interface HolderCopy {
  nameLabel: string;
  namePlaceholder: string;
  birthYearLabel: string;
  birthYearPlaceholder: string;
  birthYearHelper: string;
}

export function HolderStep({
  copy,
  holderName,
  birthYear,
  holderNameError,
  birthYearError,
  onHolderNameChange,
  onBirthYearChange,
}: {
  copy: HolderCopy;
  holderName: string;
  birthYear: string;
  holderNameError?: string;
  birthYearError?: string;
  onHolderNameChange: (value: string) => void;
  onBirthYearChange: (value: string) => void;
}) {
  return (
    <>
      <div className="mb-4">
        <FieldLabel>{copy.nameLabel}</FieldLabel>
        <Input
          className={GLASS_INPUT}
          aria-invalid={holderNameError ? true : undefined}
          aria-label={copy.nameLabel}
          placeholder={copy.namePlaceholder}
          value={holderName}
          onChange={(e) => onHolderNameChange(e.target.value)}
        />
        {holderNameError && <FieldError>{holderNameError}</FieldError>}
      </div>
      <div className="mb-4">
        <FieldLabel>{copy.birthYearLabel}</FieldLabel>
        <Input
          className={GLASS_INPUT}
          aria-invalid={birthYearError ? true : undefined}
          aria-label={copy.birthYearLabel}
          placeholder={copy.birthYearPlaceholder}
          inputMode="numeric"
          value={birthYear}
          onChange={(e) => onBirthYearChange(e.target.value)}
        />
        {birthYearError ? (
          <FieldError>{birthYearError}</FieldError>
        ) : (
          <p className="mx-0.5 mt-1.5 text-body-sm text-muted-foreground">{copy.birthYearHelper}</p>
        )}
      </div>
    </>
  );
}
