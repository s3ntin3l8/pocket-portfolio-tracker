import type { MapView } from "@/components/holdings-map/model";

/**
 * How the Holdings page lays out for its scope (DESIGN.md "Layout"): which boxes it shows, what
 * the right panel ranks, how the map groups and whether its cells carry depot codes. Pure, so the
 * page, its loading skeleton and the map all read the same decision.
 *
 * - The scope's kind comes from what is actually shown, not only from the URL: a household of
 *   one depot reads as that depot. Pass the EFFECTIVE scope: a holder scope that resolved to the
 *   aggregate (a holder with fewer than two depots) is the household.
 * - The right panel ranks one level below the scope: the household its depots, one person that
 *   person's depots with their positions nested under them (three depots or fewer; more would make
 *   the panel a second positions list), one depot its positions by value.
 * - With one or two positions there is no right panel and the map is a slim band.
 * - A box that would hold a single row (people, currencies, asset types, regions) is left out.
 */

export type HoldingsScopeKind = "household" | "person" | "depot";

/** What the right panel ranks; null when there is none. */
export type RightPanel = "depots" | "depots-nested" | "positions" | null;

/** Positions (cash balances included) up to which the map is a slim band with no right panel. */
export const SLIM_MAX_POSITIONS = 2;
/** Depots up to which a person's right panel nests their positions under each depot. */
export const NEST_MAX_DEPOTS = 3;

export interface HoldingsScopeInput {
  /** The scope the page resolved (`all`, a holder, or a portfolio). */
  scope: "all" | "holder" | "portfolio";
  /** Depots shown in the scope; omit while loading (unknown). */
  depots?: number;
  /** Positions shown, cash balances included (one map cell each); omit while loading. */
  positions?: number;
  /** People owning the depots in scope; omit while loading. */
  people?: number;
}

export interface HoldingsScopeLayout {
  kind: HoldingsScopeKind;
  rightPanel: RightPanel;
  /** The People box (a household of more than one person). */
  people: boolean;
  /** The map's Group options, first is the default. One option hides the switch. */
  mapViews: MapView[];
  /** The map is a slim band (one or two positions). */
  slimMap: boolean;
  /** Map cells and the legend carry depot codes (more than one depot in scope). */
  depotCodes: boolean;
}

export function holdingsScopeKind({
  scope,
  depots,
}: Pick<HoldingsScopeInput, "scope" | "depots">): HoldingsScopeKind {
  if (scope === "portfolio" || depots === 1) return "depot";
  return scope === "holder" ? "person" : "household";
}

export function holdingsScopeLayout(input: HoldingsScopeInput): HoldingsScopeLayout {
  const kind = holdingsScopeKind(input);
  const slimMap = input.positions !== undefined && input.positions <= SLIM_MAX_POSITIONS;
  const people = kind === "household" && (input.people === undefined || input.people > 1);

  let rightPanel: RightPanel;
  if (slimMap) rightPanel = null;
  else if (kind === "depot") rightPanel = "positions";
  else if (kind === "person" && input.depots !== undefined && input.depots <= NEST_MAX_DEPOTS)
    rightPanel = "depots-nested";
  else rightPanel = "depots";

  const mapViews: MapView[] =
    kind === "depot" ? ["type"] : people ? ["depot", "person", "type"] : ["depot", "type"];

  return { kind, rightPanel, people, mapViews, slimMap, depotCodes: kind !== "depot" };
}

/** The view the map shows for a `?view=` value: the value when the scope offers it, else its default. */
export function clampMapView(value: MapView, views: readonly MapView[]): MapView {
  return views.includes(value) ? value : (views[0] ?? value);
}

/** Keeps only the boxes that would hold more than one row (DESIGN.md "Layout"). */
export function multiRow<T extends { rows: readonly unknown[] }>(lists: readonly T[]): T[] {
  return lists.filter((l) => l.rows.length > 1);
}
