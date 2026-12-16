import { buildApp } from "./app.js";
import { demoChatProviderFromEnv } from "./services/chat/demo-stub.js";
import { demoMarketProviderFromEnv } from "./services/market-data/demo-stub.js";
import { startScheduler } from "./services/scheduler.js";

async function start() {
  // Demo only (DEMO_CHAT_STUB=1, embedded database): a scripted chat provider, so the assistant
  // panel can be rendered without a key or a network. Null everywhere else.
  const chatProvider = demoChatProviderFromEnv();
  // Demo only (DEMO_MARKET_STUB=1): refuse a misplaced flag at startup, not on the first request.
  demoMarketProviderFromEnv();
  const app = await buildApp(chatProvider ? { chatProvider } : {});

  // Close the server (and DB via the onClose hook) on termination signals.
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, async () => {
      app.log.info(`Received ${signal}, shutting down gracefully`);
      try {
        await app.close();
        process.exit(0);
      } catch (err) {
        app.log.error(err);
        process.exit(1);
      }
    });
  }

  // Best-effort: start the price-refresh scheduler BEFORE listen() so it can register
  // its onClose cleanup hook (addHook throws once the instance is listening). A
  // scheduler failure must never block the API from serving requests.
  try {
    await startScheduler(app);
  } catch (err) {
    app.log.error({ err }, "Price-refresh scheduler failed to start; continuing without it");
  }

  try {
    const address = await app.listen({
      port: app.config.PORT,
      host: app.config.HOST,
    });
    app.log.info(`Server listening at ${address}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start().catch((err) => {
  // buildApp() throwing (bad config, failed migration) rejects here before any in-function
  // try/catch can run — surface it and exit non-zero rather than dangling as an unhandled
  // rejection.
  console.error(err);
  process.exit(1);
});
