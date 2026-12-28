import type { AppConfig } from "../plugins/env.js";
import { configureTiming } from "../lib/timing.js";
import { configureFx } from "./fx.js";
import { configureMarketData } from "./market-data/config.js";
import { configureOllama } from "./parsers/ollama.js";

/**
 * Hand the validated config to the module-level services, which are called without an app
 * instance. Called once by `buildApp`, and by the command-line scripts that use them.
 */
export function configureServices(config: AppConfig): void {
  configureTiming(config);
  configureFx(config);
  configureMarketData(config);
  configureOllama(config);
}
