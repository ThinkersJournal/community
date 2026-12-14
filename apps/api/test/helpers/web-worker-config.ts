// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The `web` Worker's config, for the Node tests that pin agreement between the two
 * Workers. web is configured by apps/web/cloudflare.config.ts (adapter 15), not a
 * wrangler.jsonc, so it is IMPORTED rather than parsed as text.
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export interface WebWorkerConfig {
  name: string;
  env: Record<string, { type: string; [key: string]: unknown }>;
  exports?: unknown;
}

export async function readWebWorkerConfig(): Promise<WebWorkerConfig> {
  // A computed URL, so the api's typecheck does not pull web's `cf/config` types in.
  const url = pathToFileURL(join(import.meta.dirname, "../../../web/cloudflare.config.ts")).href;
  const loaded = (await import(/* @vite-ignore */ url)) as { default: { worker?: WebWorkerConfig } };
  if (loaded.default.worker === undefined) throw new Error("apps/web/cloudflare.config.ts exports no plain `worker` object");
  return loaded.default.worker;
}
