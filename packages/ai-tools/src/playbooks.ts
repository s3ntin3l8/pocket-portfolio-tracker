import { MAX_PROPOSED_TRANSACTIONS } from "@portfolio/api-client";

/**
 * Guided workflows over the tools: which tools to call, in what order, and what to report.
 * One source for the MCP prompts (user-voiced, for clients without skills) and the MCP skills
 * (`skills.ts`, instruction-voiced, loaded by the model on demand).
 */
export interface Playbook {
  /** Skill name: lowercase, hyphenated; also the skill's directory. */
  name: string;
  title: string;
  /** When to use it. A skill's `description` is what a client matches requests against. */
  description: string;
  /** What the model is asked to do, given the playbook's optional argument. */
  task: (arg?: string) => string;
  /** The steps: tools to call and what to report. Shared verbatim by prompt and skill. */
  steps: string;
}

export const PLAYBOOKS = {
  monthlyReview: {
    name: "monthly-review",
    title: "Monthly review",
    description:
      "Summarise how the user's Pocket portfolio did over the past month and what changed: net worth, " +
      "monthly change, income, biggest movers. Use when the user asks for a monthly review, recap or update.",
    task: () => "Review my portfolio for the past month.",
    steps:
      "Use get_net_worth (period 1y), get_performance (1m), get_income and get_insights. Report net worth, " +
      "the change over the month, income received, the biggest movers and any holdings valued at cost or " +
      "excluded for a missing FX rate. Name the basis of every gain you quote.",
  },
  taxYearCheck: {
    name: "tax-year-check",
    title: "Tax-year check",
    description:
      "Check the user's tax position for a year in Pocket: realized gains and, on the German regime, " +
      "Freistellungsauftrag (FSA) usage per depot and Vorabpauschale. Use when the user asks about their " +
      "tax year, allowance or FSA split.",
    task: (year) => `Check my tax position${year ? ` for ${year}` : " for the current year"}.`,
    steps:
      "Use get_tax_summary and get_portfolio_summary. For a past year's figures (what was withheld, what goes on " +
      "the return) also use get_tax_year_summary. Report allowance used vs available per holder and depot, " +
      "realized gains, and whether the allocation across depots looks sensible (get_fsa_allocation shows the " +
      "split per depot; explain_tax_concept explains terms like Vorabpauschale). Not tax advice.",
  },
  rebalancingPlan: {
    name: "rebalancing-plan",
    title: "Rebalancing plan",
    description:
      "Compare the user's Pocket allocation with their targets and describe which buckets are over or under " +
      "target, optionally splitting fresh cash. Use when the user asks about drift, targets or rebalancing.",
    task: (dimension) =>
      `Compare my allocation with my targets by ${dimension ?? "asset_class"} (the dimension for ` +
      "get_rebalancing).",
    steps:
      "Use get_rebalancing (with the dimension asked for; asset_class if none was named) and get_holdings. " +
      "Show the drift per bucket and describe, without computing new figures yourself, which buckets are " +
      "over or under target. If fresh cash to invest is mentioned, pass it as newCash to get_rebalancing " +
      "for the buy-only split.",
  },
  importFromText: {
    name: "import-from-text",
    title: "Import trades from text",
    description:
      "Turn a pasted broker email, contract note or trade confirmation into a DRAFT import in Pocket for the " +
      "user to review. Use when the user pastes trade details and wants them recorded.",
    task: () => "Record the trades in the text I gave you.",
    steps:
      "This needs propose_transactions, which only a write-scoped connection offers; without it, say the " +
      "connection is read-only and stop. Use list_portfolios to find the depot if the user named one, and " +
      "lookup_instrument or resolve_instrument when a security is unclear. Extract only trades you can read in " +
      "the text; never guess a price, quantity or date; ask the user instead. Call propose_transactions " +
      `once per depot, at most ${MAX_PROPOSED_TRANSACTIONS} trades per call. Nothing is booked: tell the ` +
      "user the drafts wait for their confirmation (in Activity when materialized is true, else on the " +
      "review page) and give them that link (reviewUrl if present, else reviewPath) as a Markdown link, " +
      "plus any likely duplicates it flagged.",
  },
} as const satisfies Record<string, Playbook>;

/** The user-voiced prompt text for a playbook (MCP `prompts/get`). */
export function promptText(playbook: Playbook, arg?: string): string {
  return `${playbook.task(arg)} ${playbook.steps}`;
}
