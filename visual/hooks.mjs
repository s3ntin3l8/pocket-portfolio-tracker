import { createHash } from "node:crypto";

// App hooks for visual-kit (see CONTRACT.md): log in as the seeded demo user, put the account on the
// currency each screen is shown in, and wait for the charts.

// Every scene states its settings, so none depends on the order or on a --routes filter. The German
// tax screens are read in EUR; everything else in the seed's IDR (the Indonesian final-tax scene too).
// Settings belong to the one demo user, so they are shared by every browser context: with `workers` > 1 in
// scenes.json, the scenes in SCENE_SETTINGS are `"serial": true` and render alone after the rest (in their order),
// while every other scene only writes the same defaults, which cannot disturb a scene running beside it.
// `assistantSaveHistory` is off everywhere but the saved-chats scene: turning it off deletes every stored
// conversation, so each scene starts from nothing and none depends on the order the scenes ran in.
// `assistantAttachments` is off everywhere but the two attachment scenes, for the same reason.
const SETTINGS = {
  displayCurrency: "IDR",
  taxRegime: "DE",
  assistantSaveHistory: false,
  assistantAttachments: false,
};
// These two scenes run last so their persisted task setting cannot affect another scene.
const DEMO_AI_PRIMARY = { provider: "openai-compatible", model: "demo-vision" };
const SCENE_SETTINGS = {
  "admin-ai": { visionTask: DEMO_AI_PRIMARY },
  "admin-ai-id": { visionTask: DEMO_AI_PRIMARY },
  tax: { displayCurrency: "EUR" },
  "tax-id": { displayCurrency: "EUR" },
  "tax-disposals": { displayCurrency: "EUR" },
  "tax-evidence": { displayCurrency: "EUR" },
  "tax-withheld": { displayCurrency: "EUR" },
  "tax-country": { displayCurrency: "EUR" },
  "tax-by-year": { displayCurrency: "EUR" },
  "tax-final-id": { taxRegime: "ID" },
  "tax-fsa-depots": { displayCurrency: "EUR" },
  "tax-income-depots": { displayCurrency: "EUR" },
  "tax-final-id-income": { taxRegime: "ID" },
  "tax-return": { displayCurrency: "EUR" },
  "tax-return-id": { displayCurrency: "EUR" },
  "tax-return-how": { displayCurrency: "EUR" },
  "tax-return-print": { displayCurrency: "EUR" },
  "tax-return-regime-id": { taxRegime: "ID" },
  "assistant-history-saved": { assistantSaveHistory: true },
  "assistant-attachment": { assistantAttachments: true },
  "settings-assistant-attachments": { assistantAttachments: true },
  // No rates into USD are seeded: only the household's US equities convert, the rest is excluded.
  "holdings-fx-missing": { displayCurrency: "USD" },
};

// The Holdings empty state needs a depot with nothing in it, which the seed does not have (adding
// one would change every scene's scope picker). This scene creates it through the API and selects
// it with the `pf` cookie (its id is random); every other scene deletes it first, so no scene
// depends on the order the scenes ran in. The scene is `"serial": true` so nothing renders beside it.
const EMPTY_DEPOT = "Empty depot";
const EMPTY_DEPOT_SCENES = new Set(["holdings-empty"]);
// One removal per demo (keyed by session and origin, like `warmed`), shared by every scene that starts while it runs: a scene must never delete
// the depot while a scene beside it is already rendering (its page would lose a depot mid-request).
const emptyDepotRemoved = new Map();

async function findEmptyDepot(page, origin) {
  const res = await page.request.fetch(`${origin}/api/backend/portfolios`);
  if (!res.ok()) throw new Error(`GET /portfolios failed with HTTP ${res.status()}`);
  return (await res.json()).find((p) => p.name === EMPTY_DEPOT) ?? null;
}

function removeEmptyDepot(page, origin, key) {
  if (!emptyDepotRemoved.has(key)) {
    const removal = (async () => {
      const empty = await findEmptyDepot(page, origin);
      if (!empty) return;
      const res = await page.request.fetch(`${origin}/api/backend/portfolios/${empty.id}`, {
        method: "DELETE",
      });
      if (!res.ok()) throw new Error(`DELETE /portfolios failed with HTTP ${res.status()}`);
    })();
    // A failed removal is retried by the next scene instead of being remembered as done.
    removal.catch(() => emptyDepotRemoved.delete(key));
    emptyDepotRemoved.set(key, removal);
  }
  return emptyDepotRemoved.get(key);
}

// Dismissing a reconciliation gap is stored per user, so every other scene restores what the
// dismissal scene hid, once per demo (the scene is `"serial": true`, like the empty depot's).
const DISMISS_SCENES = new Set(["activity-reconciliation-dismissed"]);
const dismissalsRestored = new Map();

function restoreDismissals(page, origin, key) {
  if (!dismissalsRestored.has(key)) {
    const restore = (async () => {
      const res = await page.request.fetch(`${origin}/api/backend/networth/anomalies`);
      if (!res.ok()) throw new Error(`GET /networth/anomalies failed with HTTP ${res.status()}`);
      for (const a of (await res.json()).anomalies) {
        if (!a.dismissed) continue;
        const url = `${origin}/api/backend/portfolios/${a.meta.portfolioId}/anomalies/dismiss`;
        const del = await page.request.fetch(url, {
          method: "DELETE",
          data: { items: [{ code: a.code, fingerprint: a.fingerprint }] },
        });
        if (!del.ok()) throw new Error(`restoring an anomaly failed with HTTP ${del.status()}`);
      }
    })();
    restore.catch(() => dismissalsRestored.delete(key));
    dismissalsRestored.set(key, restore);
  }
  return dismissalsRestored.get(key);
}

// Scenes have no upload step, so the paperclip's file chooser is answered here: the scene clicks it,
// this hands the chooser a tiny PNG. The scripted chat provider ignores the bytes.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
// Settings added by a change under review: the base side of a check may not know them (see below).
const NEW_SETTINGS = new Set(["assistantAttachments"]);
const FILE_CHOOSER_SCENES = new Set(["assistant-attachment"]);

// The demo's instrument lookup (`GET /instruments/lookup`) only knows the small fixture catalogue
// (no network provider, `DEMO_MARKET_STUB`), so a scene that shows the open result list answers it
// from a fixed list instead. As live, providers repeat the saved XETRA listing (the
// list keeps the saved one) and one listing comes from two of them (the list shows it once).
const VWCE_LISTING = {
  symbol: "VWCE",
  name: "Vanguard FTSE All-World UCITS ETF (USD) Accumulating",
  assetClass: "etf",
  isin: "IE00BK5BQT80",
};
const VWCE_LISTINGS = [
  { ...VWCE_LISTING, market: "XETRA", currency: "EUR", source: "eodhd" },
  { ...VWCE_LISTING, market: "XETRA", currency: "EUR", source: "yahoo" },
  { ...VWCE_LISTING, market: "MIL", currency: "EUR", source: "yahoo" },
  { ...VWCE_LISTING, market: "MIL", currency: "EUR", source: "justetf" },
  { ...VWCE_LISTING, market: "AMS", currency: "EUR", source: "justetf" },
  { ...VWCE_LISTING, market: "SWX", currency: "USD", source: "justetf" },
];
const LOOKUP_STUBS = {
  "add-manual-search": VWCE_LISTINGS,
  "add-event-search": VWCE_LISTINGS,
};

// The demo runs no scheduler (PGlite), so its jobs have no runs: the run-history scene answers
// `GET /admin/jobs/runs` with a fixed window around DEMO_NOW (2026-10-15T10:00Z).
const RUNS_SCENES = new Set(["admin-jobs-runs"]);
const run = (id, createdAt, status, trigger = "scheduled", error = null) => ({
  id,
  createdAt,
  startedAt: createdAt,
  finishedAt: createdAt,
  status,
  trigger,
  error,
});
const JOB_RUNS = {
  schedulerAvailable: true,
  window: { from: "2026-10-13T10:00:00.000Z", to: "2026-10-16T10:00:00.000Z" },
  now: "2026-10-15T10:00:00.000Z",
  jobs: [
    {
      name: "refresh-prices",
      label: "Price refresh",
      cron: "*/5 * * * *",
      timezone: "UTC",
      nextRunAt: "2026-10-15T10:05:00.000Z",
      missedJudgedFrom: "2026-10-13T10:00:00.000Z",
      runs: [
        run("4", "2026-10-15T09:55:00.000Z", "completed"),
        run(
          "3",
          "2026-10-15T09:42:00.000Z",
          "failed",
          "manual",
          "request to https://query.example.com/v8/quote failed: connect ETIMEDOUT",
        ),
        run("2", "2026-10-15T09:25:00.000Z", "completed"),
        run("1", "2026-10-14T16:00:00.000Z", "cancelled", "other"),
      ],
      runsTruncated: true,
      hourly: [{ hour: "2026-10-14T15:00:00.000Z", count: 12, failed: 1 }],
      missed: [{ from: "2026-10-15T09:30:00.000Z", to: "2026-10-15T09:40:00.000Z", count: 3 }],
      late: false,
      lateSince: null,
      upcoming: ["2026-10-15T10:05:00.000Z", "2026-10-15T10:10:00.000Z"],
    },
  ],
};

// The import queue scenes hand "Choose files" two CSVs: one the generic parser reads into two drafts,
// one it reads nothing from. Parsing them writes draft imports, which every scene discards again
// before it renders (once per demo, as with the empty depot), so "Waiting for review" never shows them
// and a second upload is never answered as "already uploaded".
const QUEUE_FILES = [
  {
    name: "orders.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "date,action,assetClass,ticker,name,quantity,unit,price,fees,currency\n" +
        "2026-10-01,buy,equity,BBCA,Bank Central Asia,100,shares,9500,0,IDR\n" +
        "2026-10-08,buy,equity,TLKM,Telkom Indonesia,200,shares,2800,0,IDR\n",
    ),
  },
  {
    name: "notes.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("date,action,assetClass,ticker,name,quantity,unit,price,fees,currency\n"),
  },
];
const QUEUE_SCENES = new Set(["add-import-queue", "add-import-queue-phone"]);
const AI_IMPORT_SCENES = new Set([
  "assistant-draft-card",
  "assistant-draft-card-added",
  "assistant-draft-card-added-phone",
  "assistant-draft-card-long",
  "activity-assistant-draft-phone",
  "activity-waiting-review",
  "activity-drafts-selected",
]);
// visual-kit's declarative steps have no long-press, and Activity enters selection mode on a
// phone by holding a row. This scene's hold and the two taps that follow it run in settle().
const DRAFT_SELECTION_SCENE = "activity-drafts-selected";
// Scenes whose steps pick from a list inside the add overlay: Playwright scrolls the pick into view
// and the list then collapses, so the overlay's body lands a pixel or two apart between captures.
// They settle with its scroll containers back at the top. So does the open search list: filling the
// field scrolls it into view while the results are still arriving.
const SCROLL_TOP_SCENES = new Set(["add-event-search", "add-manual-filled", "add-manual-search"]);
// Scenes that open a dialog from a button at the foot of a long page: the click scrolls the button into
// view first, so what shows behind the dialog is wherever that left the page. They settle at the page's
// end, before the click (it then has nothing to scroll) and after it (#1457).
const SCROLL_END_SCENES = new Set(["admin-add-user"]);
const queueDraftsRemoved = new Map();
const aiImportsRemoved = new Map();
// Scenes shot signed out: the landing / sign-in page (`/en`) sends a signed-in visitor on to
// Holdings, so it gets no session cookie and no per-user setup, only the route warm-up.
const SIGNED_OUT_SCENES = new Set(["home"]);

function removeQueueDrafts(page, origin, key) {
  if (!queueDraftsRemoved.has(key)) {
    const removal = (async () => {
      const res = await page.request.fetch(`${origin}/api/backend/imports`);
      if (!res.ok()) throw new Error(`GET /imports failed with HTTP ${res.status()}`);
      const names = new Set(QUEUE_FILES.map((f) => f.name));
      for (const imp of await res.json()) {
        if (imp.status !== "draft" || !names.has(imp.originalFilename)) continue;
        const del = await page.request.fetch(`${origin}/api/backend/imports/${imp.id}/discard`, {
          method: "POST",
        });
        if (!del.ok()) throw new Error(`discarding an import failed with HTTP ${del.status()}`);
      }
    })();
    removal.catch(() => queueDraftsRemoved.delete(key));
    queueDraftsRemoved.set(key, removal);
  }
  return queueDraftsRemoved.get(key);
}

function removeAiImports(page, origin, key) {
  if (!aiImportsRemoved.has(key)) {
    const removal = (async () => {
      const res = await page.request.fetch(`${origin}/api/backend/imports`);
      if (!res.ok()) throw new Error(`GET /imports failed with HTTP ${res.status()}`);
      for (const imp of await res.json()) {
        if (imp.parser !== "ai") continue;
        if (imp.status === "confirmed") {
          const del = await page.request.fetch(`${origin}/api/backend/imports/${imp.id}`, {
            method: "DELETE",
          });
          if (!del.ok()) throw new Error(`undoing an ai import failed with HTTP ${del.status()}`);
        } else if (imp.status === "draft") {
          const disc = await page.request.fetch(`${origin}/api/backend/imports/${imp.id}/discard`, {
            method: "POST",
          });
          if (!disc.ok())
            throw new Error(`discarding an ai import failed with HTTP ${disc.status()}`);
        }
        const clr = await page.request.fetch(`${origin}/api/backend/imports/${imp.id}/clear`, {
          method: "DELETE",
        });
        if (!clr.ok()) throw new Error(`clearing an ai import failed with HTTP ${clr.status()}`);
      }
    })();
    removal.catch(() => aiImportsRemoved.delete(key));
    aiImportsRemoved.set(key, removal);
  }
  return aiImportsRemoved.get(key);
}

// The one question of the saved-chats scene, answered by the demo's scripted chat provider
// (services/api/src/services/chat/demo-stub.ts). Stored under the frozen DEMO_NOW clock.
const SAVED_CHAT_QUESTION = "How is my portfolio doing?";

// Charts that must be drawn before a screen is shot.
const MIN_CHARTS = {
  holdings: 1,
  "holdings-range": 1,
  insights: 1,
  instrument: 1,
  "instrument-id": 1,
};

// Scenes that start on a list and click through to a page whose URL carries a seeded id (random per
// demo start, so no scene can name it): the route they end on, as a path prefix. `settle` runs on the
// list (before the steps) and on the page (after them), so either is a valid place to be.
const END_PREFIX = {
  instrument: "/en/instruments/",
  "instrument-id": "/id/instruments/",
  "instrument-bond": "/en/instruments/",
  "instrument-income": "/en/instruments/",
  "settings-portfolio-edit": "/en/settings/portfolios/",
  "assistant-draft-card-added": "/en/transactions",
  "assistant-draft-card-added-phone": "/en/transactions",
  "activity-assistant-draft-phone": "/en/transactions",
};

// The same endpoints the app's own settings controls write, reached through the web app's proxy.
const ENDPOINTS = {
  displayCurrency: { method: "PATCH", path: "/api/backend/me" },
  taxRegime: { method: "PUT", path: "/api/backend/me/preferences" },
  assistantSaveHistory: { method: "PUT", path: "/api/backend/me/preferences" },
  assistantAttachments: { method: "PUT", path: "/api/backend/me/preferences" },
};

/** The demo as the browser reaches it (the launcher aliases the host when it has no host network). */
function demoOrigin(cfg) {
  const url = new URL(cfg.demo.url);
  if (process.env.VISUAL_KIT_HOST_ALIAS) url.hostname = process.env.VISUAL_KIT_HOST_ALIAS;
  return url.origin;
}

// A route's first loads on a cold `next dev` do not look alike: its chunks compile and its Suspense boundaries
// resolve over the first few requests, and the cards land a pixel off until they settle. Each route is therefore
// loaded, unshot, until two loads in a row render the same, once per demo and before its first shot. Keyed by the
// session too: the base and the head demo are different servers.
const warmed = new Map();

export async function beforeScene({ context, page, scene, cfg, host }) {
  const origin = demoOrigin(cfg);
  if (SIGNED_OUT_SCENES.has(scene.name)) {
    await context.clearCookies();
    const key = `signed-out${origin}${scene.path}`;
    const running = warmed.get(key);
    if (running) return running.catch(() => {});
    const warming = warmUp(context, new URL(scene.path, origin).toString());
    warmed.set(key, warming);
    return warming.catch((err) => {
      warmed.delete(key);
      throw err;
    });
  }
  // Not cached: the base and the head demo of a check have different secrets.
  const cookie = JSON.parse(await host("session"));
  await context.addCookies([{ ...cookie, url: origin, httpOnly: true, sameSite: "Lax" }]);

  const { visionTask, ...settings } = { ...SETTINGS, ...SCENE_SETTINGS[scene.name] };
  for (const [key, value] of Object.entries(settings)) {
    const { method, path } = ENDPOINTS[key];
    const res = await page.request.fetch(`${origin}${path}`, { method, data: { [key]: value } });
    if (!res.ok()) throw new Error(`${method} ${path} failed with HTTP ${res.status()}`);
    const body = await res.json();
    // A base that predates a setting does not echo it, and has nothing to reset to its default
    // (`false`): without this every scene would fail on the base and be reported as new. Turning one
    // ON still has to stick, so a scene that needs the setting fails on such a base, as it should.
    if (!(key in body) && NEW_SETTINGS.has(key) && value === false) continue;
    // String compare: the API may echo a coerced form.
    const echoed = body[key];
    if (String(echoed) !== String(value))
      throw new Error(`setting ${key} to ${value} did not stick (API answered ${echoed})`);
  }

  if (visionTask) {
    const res = await page.request.patch(`${origin}/api/backend/admin/ai/tasks/vision`, {
      data: visionTask,
    });
    if (!res.ok()) throw new Error(`Setting the demo vision task failed with HTTP ${res.status()}`);
  }

  if (EMPTY_DEPOT_SCENES.has(scene.name)) {
    let empty = await findEmptyDepot(page, origin);
    if (!empty) {
      const res = await page.request.fetch(`${origin}/api/backend/portfolios`, {
        method: "POST",
        data: { name: EMPTY_DEPOT, baseCurrency: "EUR", country: "DE" },
      });
      if (!res.ok()) throw new Error(`POST /portfolios failed with HTTP ${res.status()}`);
      empty = await res.json();
    }
    // The next scene removes it again, once (see removeEmptyDepot).
    emptyDepotRemoved.delete(`${cookie.value}${origin}`);
    await context.addCookies([{ name: "pf", value: empty.id, url: origin, sameSite: "Lax" }]);
  } else {
    await removeEmptyDepot(page, origin, `${cookie.value}${origin}`);
  }

  await restoreDismissals(page, origin, `${cookie.value}${origin}`);
  // The scene after this one restores what it hides.
  if (DISMISS_SCENES.has(scene.name)) dismissalsRestored.delete(`${cookie.value}${origin}`);

  // Before every scene, serial ones included: each starts from no leftover drafts. Re-arm after every
  // serial scene so any draft it writes is cleared before the next scene renders.
  await removeQueueDrafts(page, origin, `${cookie.value}${origin}`);
  if (scene.serial || QUEUE_SCENES.has(scene.name))
    queueDraftsRemoved.delete(`${cookie.value}${origin}`);
  if (QUEUE_SCENES.has(scene.name)) {
    page.on("filechooser", (chooser) => chooser.setFiles(QUEUE_FILES));
  }

  await removeAiImports(page, origin, `${cookie.value}${origin}`);
  if (scene.serial || AI_IMPORT_SCENES.has(scene.name)) {
    aiImportsRemoved.delete(`${cookie.value}${origin}`);
  }
  if (scene.name === DRAFT_SELECTION_SCENE) {
    const res = await page.request.fetch(`${origin}/api/backend/portfolios`);
    if (!res.ok()) throw new Error(`GET /portfolios failed with HTTP ${res.status()}`);
    const tr = (await res.json()).find((p) => p.name === "Trade Republic");
    if (!tr) throw new Error(`${DRAFT_SELECTION_SCENE}: no Trade Republic depot in the demo`);
    const prop = await page.request.fetch(`${origin}/api/backend/imports/propose`, {
      method: "POST",
      data: {
        portfolioId: tr.id,
        transactions: [
          {
            action: "deposit",
            quantity: "1",
            price: "100",
            currency: "EUR",
            executedAt: "2026-10-02",
          },
          {
            action: "deposit",
            quantity: "1",
            price: "200",
            currency: "EUR",
            executedAt: "2026-10-03",
          },
          {
            action: "deposit",
            quantity: "1",
            price: "300",
            currency: "EUR",
            executedAt: "2026-10-04",
          },
        ],
      },
    });
    if (!prop.ok()) throw new Error(`POST /imports/propose failed with HTTP ${prop.status()}`);
  }

  if (scene.name === "activity-waiting-review") {
    const prop = await page.request.fetch(`${origin}/api/backend/imports/propose`, {
      method: "POST",
      data: {
        transactions: [
          {
            action: "buy",
            ticker: "VWCE",
            name: "Vanguard FTSE All-World",
            quantity: "10",
            price: "128.44",
            currency: "EUR",
            executedAt: "2026-10-08",
          },
        ],
      },
    });
    if (!prop.ok()) throw new Error(`POST /imports/propose failed with HTTP ${prop.status()}`);
  }

  if (LOOKUP_STUBS[scene.name]) {
    const json = LOOKUP_STUBS[scene.name];
    await page.route("**/api/backend/instruments/lookup?**", (route) => route.fulfill({ json }));
  }

  if (RUNS_SCENES.has(scene.name)) {
    await page.route("**/api/backend/admin/jobs/runs", (route) =>
      route.fulfill({ json: JOB_RUNS }),
    );
  }

  if (FILE_CHOOSER_SCENES.has(scene.name)) {
    page.on("filechooser", (chooser) =>
      chooser.setFiles({ name: "statement.png", mimeType: "image/png", buffer: PNG_1X1 }),
    );
  }

  // A stored conversation to list: asked through the web proxy, read to the end so it is saved.
  if (settings.assistantSaveHistory) {
    const res = await page.request.fetch(`${origin}/api/backend/assistant/chat`, {
      method: "POST",
      data: { messages: [{ role: "user", content: SAVED_CHAT_QUESTION }], scope: "all" },
    });
    if (!res.ok()) throw new Error(`POST /assistant/chat failed with HTTP ${res.status()}`);
    if (!(await res.text()).includes("event: conversation"))
      throw new Error("the demo's chat turn was not saved (is the scripted provider on?)");
  }

  // Not in a loop's recording context: a second page there would be recorded and shift the trim.
  if (scene.loop) return;
  const key = `${cookie.value}${scene.path}`;
  // With `workers` > 1 the other variants of a scene start while the first still warms its route: they wait for
  // that warm-up instead of loading a route that is still compiling. A failed warm-up fails only the variant that
  // ran it, as before; the variants waiting on it go on to their own shot, and the next one to start warms again.
  const running = warmed.get(key);
  if (running) return running.catch(() => {});
  const warming = warmUp(context, new URL(scene.path, origin).toString());
  warmed.set(key, warming);
  await warming.catch((err) => {
    warmed.delete(key);
    throw err;
  });
}

async function warmUp(context, url) {
  const warm = await context.newPage();
  try {
    let previous = "";
    for (let load = 0; load < 8; load++) {
      await warm.goto(url, { waitUntil: "load" });
      await warm.waitForLoadState("networkidle").catch(() => {});
      await warm.waitForTimeout(1500);
      const look = createHash("md5")
        .update(await warm.screenshot({ fullPage: true, animations: "disabled" }))
        .digest("hex");
      if (look === previous) break;
      previous = look;
    }
  } finally {
    await warm.close();
  }
}

/** What is still pending on the page, as short reasons (empty when it is ready). */
function pending(min, path, prefix) {
  const reasons = [];
  // A dropped session cookie redirects every route to sign-in; say so instead of "0/2 charts drawn".
  // A scene's path may carry a query (`/en/holdings?view=person`): only the path part is compared.
  const want = path.split("?")[0];
  const at = location.pathname;
  if (at !== want && !(prefix && at.startsWith(prefix)))
    reasons.push(`redirected to ${at}, not ${want}${prefix ? ` or ${prefix}…` : ""}`);
  if (document.querySelector('[aria-busy="true"], [data-chart-loading]'))
    reasons.push("chart or data still loading");
  const drawn = [...document.querySelectorAll(".recharts-wrapper")].filter((c) =>
    c.querySelector(".recharts-surface path[d]"),
  );
  if (drawn.length < min) reasons.push(`${drawn.length}/${min} expected charts drawn`);
  // The demo runs `next dev`: wait out a route compile.
  const portal = document.querySelector("nextjs-portal")?.shadowRoot;
  if (/Compiling|Building/.test(portal?.textContent ?? "")) reasons.push("dev server compiling");
  return reasons;
}

/**
 * What the page shows when it is stuck, for the failure message: none of these states heals by waiting (an error
 * boundary, a loader's failure card, a hidden page that runs no animation frames), so name the one it is in.
 */
function stuckState() {
  const wrappers = document.querySelectorAll(".recharts-wrapper").length;
  const surfaces = document.querySelectorAll(".recharts-surface").length;
  // `||`, not `??`: an error boundary or a failed loader can leave `<main>` present but empty.
  const text = (document.querySelector("main")?.innerText || document.body.innerText || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  return `page ${document.visibilityState}, ${wrappers} chart wrapper(s), ${surfaces} surface(s), main reads ${JSON.stringify(text)}`;
}

// Values the demo makes up at every start differ between captures, so they are masked: the pipeline's
// own access-token prefix (Settings › Data & connections) and the scratch directory the demo stores
// its files in (`pocket-demo-XXXXXX`, Admin › Storage). Runs in the page (self-contained).
//
// Never rewrite a node before React has committed its hydration: hydration would then find text that
// differs from what it renders, and fail with the dev overlay's "server rendered text didn't match"
// (#1597). On a loaded runner a page is drawn long before it is hydrated. So a node is rewritten only
// once it is in React's committed tree (a fiber key on the node is not enough: it is set during a
// render pass that may still be thrown away and redone). The wait counts tries, not time: the
// capture's clock is frozen.
export async function maskDemoValues({ tries = 240, intervalMs = 250 } = {}) {
  // `has` (no /g) for tests: a /g regex keeps `lastIndex` between calls and skips matches.
  const MASKS = [
    {
      has: /pt_[\w-]{4,}/,
      all: /pt_[\w-]{4,}/g,
      to: "pt_masked",
      left: /pt_(?!masked)[\w-]{4,}/,
    },
    {
      has: /pocket-demo-[\w-]{6}/,
      all: /pocket-demo-[\w-]{6}/g,
      to: "pocket-demo-masked",
      left: /pocket-demo-(?!masked)[\w-]{6}/,
    },
  ];
  const mask = (v) =>
    MASKS.reduce((acc, m) => (m.has.test(acc) ? acc.replace(m.all, m.to) : acc), v);
  const changes = (v) => Boolean(v) && mask(v) !== v;
  // The DOM nodes of the committed tree. Next hydrates the whole document, so the root is on it.
  const rootKey = () => Object.keys(document).find((k) => k.startsWith("__reactContainer$"));
  const committed = () => {
    const key = rootKey();
    const nodes = new Set();
    const stack = [key && document[key].stateNode.current];
    while (stack.length) {
      const fiber = stack.pop();
      if (!fiber) continue;
      if (fiber.stateNode instanceof Node) nodes.add(fiber.stateNode);
      stack.push(fiber.child, fiber.sibling);
    }
    return nodes;
  };
  // A lone string child has no fiber of its own: it is compared as its element hydrates.
  const unhydrated = (found) => {
    if (!found.length) return undefined;
    const nodes = committed();
    return found.find(
      ({ node }) =>
        !nodes.has(node) &&
        !(
          node.nodeType === Node.TEXT_NODE &&
          node.parentNode.childNodes.length === 1 &&
          nodes.has(node.parentNode)
        ),
    );
  };
  // Text nodes, and the attributes a screenshot or the accessibility tree can show.
  const ATTRS = ["title", "aria-label", "value", "placeholder"];
  const find = () => {
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.parentElement?.closest("script, style") && changes(n.nodeValue))
        found.push({ node: n });
    }
    for (const el of document.body.querySelectorAll("[title], [aria-label], input, textarea")) {
      const attrs = ATTRS.filter((a) => changes(el.getAttribute(a)));
      const value = "value" in el && changes(el.value);
      if (attrs.length || value) found.push({ node: el, attrs, value });
    }
    return found;
  };
  let found = find();
  for (let i = 0, pending; (pending = unhydrated(found)); i++) {
    // One line: visual-kit keeps only the first. It names the element, never the value.
    if (i >= tries) {
      const el = pending.attrs ? pending.node : pending.node.parentElement;
      const where = `<${el.tagName.toLowerCase()} class="${el.getAttribute("class") ?? ""}">`;
      const why = rootKey() ? "never hydrated" : "has no React root on `document`";
      throw new Error(`a per-start demo value in ${where} ${why}`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
    found = find();
  }
  for (const { node, attrs, value } of found) {
    if (!attrs) node.nodeValue = mask(node.nodeValue);
    else {
      for (const attr of attrs) node.setAttribute(attr, mask(node.getAttribute(attr)));
      if (value) node.value = mask(node.value);
    }
  }
  // Fail loudly rather than let an unmasked value make the shots non-deterministic.
  const text = document.body.innerText ?? document.body.textContent;
  if (find().length || MASKS.some((m) => m.left.test(text)))
    throw new Error("a per-start demo value is still visible after masking");
}

// Puts the dialog's scroll containers back at the top, once they have come to rest. The form smooth
// scrolls a focused field into view (`useFocusScroll`), and a `scrollTop` written while that is still
// running can leave the body a few px off, which then holds still and is captured (#1504). So wait
// until every offset and height has held for 1.5 s first. Runs in the page (self-contained).
export async function resetDialogScroll() {
  const all = () => [...document.querySelectorAll("[role=dialog], [role=dialog] *")];
  const read = () =>
    all()
      .map((e) => `${e.scrollTop},${e.scrollHeight}`)
      .join("|");
  let last = read();
  let steady = 0;
  for (let i = 0; steady < 6; i++) {
    if (i >= 80) throw new Error("the dialog keeps scrolling");
    await new Promise((resolve) => setTimeout(resolve, 250));
    const now = read();
    steady = now === last ? steady + 1 : 0;
    last = now;
  }
  for (const el of all()) if (el.scrollTop > 0) el.scrollTop = 0;
}

// Puts the app's scroll container at its end, once its offset and height have held for 1.5 s. The window
// never scrolls (`AppShell` scrolls `[data-shell="scroll"]`), so a missing container fails the scene.
// Works behind an open dialog too: the scroll lock stops wheel and touch, not a `scrollTop` write.
// Runs in the page (self-contained).
export async function scrollPageToEnd() {
  const scroller = () => document.querySelector('[data-shell="scroll"]');
  if (!scroller()) throw new Error("no scroll container to put at its end");
  const read = () => `${scroller()?.scrollTop},${scroller()?.scrollHeight}`;
  let last = read();
  let steady = 0;
  for (let i = 0; steady < 6; i++) {
    if (i >= 80) throw new Error("the page keeps scrolling");
    await new Promise((resolve) => setTimeout(resolve, 250));
    const now = read();
    steady = now === last ? steady + 1 : 0;
    last = now;
  }
  const end = scroller();
  end.scrollTop = end.scrollHeight;
}

// Enters Activity's phone selection mode with a 450ms hold on the first draft row, then taps
// the next two rows. Pointer events are dispatched directly so the action never scrolls the
// page under the fixed selection bar.
async function selectThreeDraftRows(page) {
  const rows = page.locator("[data-testid=activity-row]");
  await rows.first().waitFor({ state: "visible" });
  // settle can run twice on one scene; keep the selection the first pass made.
  if (await page.getByText("3 selected").isVisible()) return;
  const press = (type) =>
    rows.first().evaluate((el, eventType) => {
      const r = el.getBoundingClientRect();
      el.dispatchEvent(
        new PointerEvent(eventType, {
          bubbles: true,
          clientX: r.x + r.width / 2,
          clientY: r.y + r.height / 2,
          pointerId: 1,
          pointerType: "touch",
          isPrimary: true,
        }),
      );
    }, type);
  await press("pointerdown");
  await page.waitForTimeout(700);
  await press("pointerup");
  // The synthetic hold emits no click, so the row would swallow the next click as the tail
  // of its long press; consume that flag on the first row (already selected) before tapping.
  for (const i of [0, 1, 2]) {
    await rows.nth(i).evaluate((el) => el.click());
  }
  await page.getByText("3 selected").waitFor({ state: "visible" });
}

export async function settle({ page, scene }) {
  const min = MIN_CHARTS[scene.name] ?? 0;
  const args = [min, scene.path, END_PREFIX[scene.name] ?? null].map((a) => JSON.stringify(a));
  await page
    .waitForFunction(`(${pending})(${args.join(", ")}).length === 0`, null, {
      timeout: 60_000,
      polling: 250,
    })
    .catch(async () => {
      // Both guarded: a crashed or closed page (one way to draw no charts) still fails with the scene's name.
      const left = await page
        .evaluate(`(${pending})(${args.join(", ")})`)
        .catch((err) => [`reasons unreadable: ${err.message.split("\n")[0]}`]);
      const state = await page
        .evaluate(`(${stuckState})()`)
        .catch((err) => `state unreadable: ${err.message.split("\n")[0]}`);
      throw new Error(`${scene.name}: not ready after 60s (${left.join(", ")}; ${state})`);
    });
  if (scene.name === DRAFT_SELECTION_SCENE) await selectThreeDraftRows(page);
  if (SCROLL_TOP_SCENES.has(scene.name))
    await page.evaluate(resetDialogScroll).catch((err) => {
      throw new Error(`${scene.name}: ${err.message.split("\n")[0]}`);
    });
  if (SCROLL_END_SCENES.has(scene.name))
    await page.evaluate(scrollPageToEnd).catch((err) => {
      throw new Error(`${scene.name}: ${err.message.split("\n")[0]}`);
    });
  await page.evaluate(maskDemoValues).catch((err) => {
    throw new Error(`${scene.name}: ${err.message.split("\n")[0]}`);
  });
  // A scene that shoots one element is captured after the page scrolls it into view, and that scroll is
  // what makes the page's own back link leave the top bar's view: the bar swaps its wordmark for a
  // stand-in a frame or two later (an IntersectionObserver). Scroll first, here, so that swap has
  // happened by the time the steadiness check below passes, not after the capture has begun.
  // A scene whose own steps open the target (instrument-income) has nothing to scroll to yet.
  const target = scene.target ? page.locator(scene.target).first() : null;
  if (target && (await target.count()) > 0) await target.scrollIntoViewIfNeeded();
  // Recharts' entrance animation, late font swaps and client refetches are not covered by reduced motion
  // or by network idle: wait until every element has held its box (transforms included) for 1.5 s.
  await page
    .evaluate(async () => {
      const boxes = () =>
        [...document.querySelectorAll("body *")]
          .map((e) => {
            const r = e.getBoundingClientRect();
            return [r.x, r.y, r.width, r.height].map((n) => n.toFixed(2)).join(",");
          })
          .join("|");
      let last = boxes();
      let steady = 0;
      for (let i = 0; i < 80; i++) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        const now = boxes();
        steady = now === last ? steady + 1 : 0;
        if (steady >= 6) return;
        last = now;
      }
      throw new Error("the page keeps moving");
    })
    .catch((err) => {
      throw new Error(`${scene.name}: ${err.message.split("\n")[0]}`);
    });
  // An open Next dev overlay with issues means the page is broken; the indicator itself is hidden.
  // The failure quotes the overlay's visible text (its styles left out), so a transient dev-server error is named.
  const issues = await page.evaluate(() => {
    const root = document.querySelector("nextjs-portal")?.shadowRoot;
    if (!root?.querySelector("[data-issues]") && !/\bIssues?\b/.test(root?.textContent ?? ""))
      return null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement?.closest("style, script")) parts.push(node.textContent);
    }
    return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, 200);
  });
  if (issues !== null)
    throw new Error(
      `${scene.name}: the Next dev overlay reports issues (${JSON.stringify(issues)})`,
    );
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
}
