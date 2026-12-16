/**
 * The instant a money-weighted return ends on: the date of the terminal flow of an XIRR
 * (and of an open trade). That is the current time, except in the demo (`DEMO_MARKET_STUB=1`,
 * refused at startup without an embedded database), whose clock starts at `DEMO_NOW` and
 * ticks: there it stays at `DEMO_NOW`, so the figures don't move with the demo's uptime.
 */
export function valuationNow(env: Record<string, string | undefined> = process.env): Date {
  const demoNow = env.DEMO_MARKET_STUB === "1" ? env.DEMO_NOW : undefined;
  return demoNow ? new Date(demoNow) : new Date();
}
