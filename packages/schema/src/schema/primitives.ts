import { Decimal } from "decimal.js";
import { z } from "zod";

export const decimalString = z.string().regex(/^-?\d+(\.\d+)?$/, "must be a decimal string");

export const nonNegativeDecimal = z
  .string()
  .regex(
    /^\d{1,24}(\.\d{1,18})?$/,
    "must be an unsigned decimal with up to 24 integer and 18 fraction digits",
  );

// Zod still runs a refinement after the format check fails, and `new Decimal` throws on a
// non-number, so these pass such a value through: `decimalString` has already rejected it.
const refineDecimal = (check: (value: Decimal) => boolean, message: string) =>
  decimalString.refine((v) => !decimalString.safeParse(v).success || check(new Decimal(v)), {
    message,
  });

/** A rate or share as a FRACTION: "0.0635" is 6.35%. */
export const fractionRate = refineDecimal(
  (v) => !v.isNegative() && v.lte(1),
  "must be a fraction between 0 and 1, not a percent",
);

export const positiveDecimal = refineDecimal((v) => v.gt(0), "must be greater than 0");

export const currencyCode = z
  .string()
  .trim()
  .length(3)
  .transform((s) => s.toUpperCase());
