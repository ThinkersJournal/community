// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Write a Wrangler config for the BUILT `web` Worker, for LOCAL dev and e2e only.
 *
 * WHY: @astrojs/cloudflare 15 is configured by cloudflare.config.ts and builds to
 * `.cloudflare/output/v1/`. Production deploys that with `cf`. Local dev and the
 * e2e suite run web next to the api under `wrangler dev` (two processes, and one
 * single-process server with web as an auxiliary Worker), and wrangler cannot
 * read either. This converts the built `worker.config.json` into
 * `.cloudflare/local/wrangler.json`. NOTHING here is ever deployed.
 *
 * The mapping is NOT written by hand: `BuildOutputWorkerConfigSchema` and
 * `convertToWranglerConfig` are Cloudflare's own (@cloudflare/config, the package
 * the Vite plugin writes the output with). The schema is strict, so a top-level
 * key or binding type it does not know THROWS here instead of being dropped.
 *
 * `.dev.vars`: wrangler reads it from the directory of the config file, so
 * apps/web/.dev.vars is copied next to the generated config.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { BuildOutputWorkerConfigSchema, convertToWranglerConfig } from "@cloudflare/config";

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * @param {unknown} built The parsed `worker.config.json`.
 * @param {{ bundleDir: string, assetsDir: string }} paths Relative to the directory
 *   the returned config will be written to.
 */
export function toLocalWranglerConfig(built, { bundleDir, assetsDir }) {
  const { manifest, ...worker } = BuildOutputWorkerConfigSchema.parse(built);
  if (manifest === undefined) {
    throw new Error("[local-wrangler-config] worker.config.json has no `manifest`, so there is no main module to run.");
  }
  // A listed module carries a type (wasm, text, data) that the rules below would
  // not reproduce. The adapter's build lists none; fail if that changes.
  const listed = Object.keys(manifest.modules);
  if (listed.length > 0) {
    throw new Error(`[local-wrangler-config] manifest.modules is not empty (${listed.join(", ")}): teach this script its module types first.`);
  }
  const config = convertToWranglerConfig({ worker });
  return {
    ...config,
    main: `${bundleDir}/${manifest.mainModule}`,
    // The bundle is already built: upload it as is, and find its chunks.
    no_bundle: true,
    rules: [{ type: "ESModule", globs: ["**/*.js", "**/*.mjs"] }],
    ...(config.assets === undefined ? {} : { assets: { ...config.assets, directory: assetsDir } }),
  };
}

/** Convert the build output under `webDir`; returns the path written. */
export function writeLocalWranglerConfig(webDir = WEB_DIR) {
  const workerDir = join(webDir, ".cloudflare", "output", "v1", "workers", "default");
  const localDir = join(webDir, ".cloudflare", "local");
  const built = JSON.parse(readFileSync(join(workerDir, "worker.config.json"), "utf8"));
  const posix = (dir) => relative(localDir, dir).replaceAll("\\", "/");
  const config = toLocalWranglerConfig(built, {
    bundleDir: posix(join(workerDir, "bundle")),
    assetsDir: posix(join(workerDir, "assets")),
  });

  mkdirSync(localDir, { recursive: true });
  const target = join(localDir, "wrangler.json");
  writeFileSync(target, `${JSON.stringify(config, null, 2)}\n`, "utf8");

  const devVars = join(webDir, ".dev.vars");
  if (existsSync(devVars)) copyFileSync(devVars, join(localDir, ".dev.vars"));
  else rmSync(join(localDir, ".dev.vars"), { force: true });
  return target;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`wrote ${writeLocalWranglerConfig()}`);
}
