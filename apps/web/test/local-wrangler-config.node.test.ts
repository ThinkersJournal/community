// SPDX-License-Identifier: MIT OR Apache-2.0
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { toLocalWranglerConfig, writeLocalWranglerConfig } from "../scripts/local-wrangler-config.mjs";

/** The build output's `worker.config.json`, cut to the shapes the converter must carry. */
const built = () => ({
  name: "w",
  compatibilityDate: "2026-08-04",
  assets: { runWorkerFirst: true },
  cache: { enabled: true },
  env: {
    ASSETS: { type: "assets" },
    API: { type: "worker", worker: "api" },
    DO: { type: "durable-object", worker: "api", exportName: "C" },
    LIMIT: { type: "rate-limit", namespace: "1", simple: { limit: 5, period: 60 } },
    FLAG: { type: "text", value: "on" },
    META: { type: "version-metadata" },
  },
  manifest: { type: "partial", mainModule: "entry.mjs", modules: {} },
});
const paths = { bundleDir: "../b", assetsDir: "../a" };

describe("toLocalWranglerConfig", () => {
  it("carries every binding into wrangler's shape and points at the built bundle", () => {
    expect(toLocalWranglerConfig(built(), paths)).toEqual({
      name: "w",
      compatibility_date: "2026-08-04",
      cache: { enabled: true },
      services: [{ binding: "API", service: "api" }],
      durable_objects: { bindings: [{ name: "DO", class_name: "C", script_name: "api" }] },
      ratelimits: [{ name: "LIMIT", namespace_id: "1", simple: { limit: 5, period: 60 } }],
      vars: { FLAG: "on" },
      version_metadata: { binding: "META" },
      assets: { binding: "ASSETS", run_worker_first: true, directory: "../a" },
      main: "../b/entry.mjs",
      no_bundle: true,
      rules: [{ type: "ESModule", globs: ["**/*.js", "**/*.mjs"] }],
    });
  });

  it("throws on a top-level key it does not know, rather than dropping it", () => {
    expect(() => toLocalWranglerConfig({ ...built(), somethingNew: true }, paths)).toThrow(/somethingNew/);
  });

  it("throws on a binding type it does not know", () => {
    expect(() => toLocalWranglerConfig({ ...built(), env: { X: { type: "hologram" } } }, paths)).toThrow();
    // Control: the same shape with a known type converts.
    expect(() => toLocalWranglerConfig({ ...built(), env: { X: { type: "assets" } } }, paths)).not.toThrow();
  });

  it("throws on a listed module, whose type the rules would not reproduce, and on a missing manifest", () => {
    const manifest = { type: "partial", mainModule: "entry.mjs", modules: { "a.wasm": { type: "wasm" } } };
    expect(() => toLocalWranglerConfig({ ...built(), manifest }, paths)).toThrow(/a\.wasm/);
    expect(() => toLocalWranglerConfig({ ...built(), manifest: undefined }, paths)).toThrow(/no `manifest`/);
  });
});

describe("writeLocalWranglerConfig", () => {
  let web: string;
  beforeEach(() => {
    web = mkdtempSync(join(tmpdir(), "local-wrangler-"));
    const worker = join(web, ".cloudflare", "output", "v1", "workers", "default");
    mkdirSync(worker, { recursive: true });
    writeFileSync(join(worker, "worker.config.json"), JSON.stringify(built()));
  });
  afterEach(() => rmSync(web, { recursive: true, force: true }));

  it("writes relative paths, and keeps the copy of .dev.vars in step with the source", () => {
    writeFileSync(join(web, ".dev.vars"), "PURGE_SECRET=x\n");
    const target = writeLocalWranglerConfig(web);
    expect(target).toBe(join(web, ".cloudflare", "local", "wrangler.json"));
    const config = JSON.parse(readFileSync(target, "utf8")) as { main: string; assets: { directory: string } };
    expect(config.main).toBe("../output/v1/workers/default/bundle/entry.mjs");
    expect(config.assets.directory).toBe("../output/v1/workers/default/assets");
    const copy = join(web, ".cloudflare", "local", ".dev.vars");
    expect(readFileSync(copy, "utf8")).toBe("PURGE_SECRET=x\n");

    rmSync(join(web, ".dev.vars"));
    writeLocalWranglerConfig(web);
    expect(existsSync(copy)).toBe(false);
  });

  it("fails when there is no build output", () => {
    rmSync(join(web, ".cloudflare"), { recursive: true });
    expect(() => writeLocalWranglerConfig(web)).toThrow(/ENOENT/);
  });
});
