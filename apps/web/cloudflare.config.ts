// SPDX-License-Identifier: MIT OR Apache-2.0
//
// The `web` Worker: server-rendered Astro (see astro.config.mjs). It owns NO data
// of its own: every stateful operation is delegated to the `api` Worker over the
// `API` Service Binding below. No KV or Hyperdrive here; if this Worker ever needs
// one, that is a design smell.
//
// This file replaced apps/web/wrangler.jsonc with @astrojs/cloudflare 15. The api
// Worker is still a Wrangler project (apps/api/wrangler.jsonc).
//
// ⚠️ NO `entrypoint` HERE ON PURPOSE. The adapter's customizer supplies
// "@astrojs/cloudflare/entrypoints/server" (dist/cloudflare-config.js, 15.0.0).
//
// ⚠️ WRANGLER CANNOT READ THIS FILE. `pnpm --filter @thinkersjournal/web build`
// writes `.cloudflare/output/v1/` (what `cf deploy --prebuilt` uploads), and then
// apps/web/scripts/local-wrangler-config.mjs converts its worker.config.json into
// `.cloudflare/local/wrangler.json` for `wrangler dev` (local and e2e only, never
// deployed). Edit bindings HERE; both of those are build output.
import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "thinkersjournal-web",
    // Was 2026-07-13 in wrangler.jsonc; raised in the adapter 15 migration.
    // test/workers-cache.test.ts requires at least 2026-07-06 (Workers Cache).
    compatibilityDate: "2026-08-04",
    compatibilityFlags: ["nodejs_compat"],

    // ⚠️ WORKERS CACHE: an HTTP cache IN FRONT of this Worker. A HIT DOES NOT RUN
    // THIS WORKER at all: no CPU, no Service-Binding hop to `api`, no Postgres.
    // Tiered by default, with request collapsing, and available on workers.dev as
    // well as a custom domain.
    //
    // ⚠️ TO TURN IT OFF, set `enabled: false` HERE. Deleting this block does NOT
    // turn it off. The adapter (15.0.0, dist/cloudflare-config.js) injects
    // `{ enabled: true }` only when a "cloudflare" cache provider is configured
    // in astro.config.mjs and `cache` is ABSENT:
    //
    //     ...needsWorkerCache && !worker.cache ? { cache: { enabled: true } } : {}
    //
    //   provider + cache ABSENT           -> enabled (injected)
    //   provider + `{ enabled: false }`   -> disabled (passed through)
    //   provider + `{ enabled: true }`    -> enabled
    //
    // (Adapter 14 rewrote `false` to `true`; 15 does not. Pinned by
    // test/workers-cache.test.ts.) What `context.cache.invalidate` does with the
    // provider wired and the cache off has not been verified.
    //
    // ⚠️ THE UNSAFE COMBINATION is `enabled: true` WITHOUT the provider in
    // astro.config.mjs. The adapter then no longer stamps
    // `Cloudflare-CDN-Cache-Control: no-store` on responses that did not opt in,
    // and to Workers Cache a 200 with no cache directives is NOT uncached: RFC 9111
    // heuristic freshness stores it for TWO HOURS. Cookie is not in the cache key
    // and does not bypass, so authed HTML would be served to everyone.
    //
    // ⚠️ THE WORKER VERSION IS IN THE CACHE KEY by default, and that default is
    // LOAD-BEARING. The markdown pipeline is bundled INTO this Worker and renders
    // at READ time, so a sanitizer fix or PIPELINE_VERSION bump changes the bundle,
    // hence the version, hence every cache key: every cached render goes cold
    // atomically on deploy, with no purge. A `Cache-Tag` is only a purge handle,
    // not part of the key. DO NOT ADD `crossVersionCache: true`: the new, patched
    // code would keep serving the OLD, vulnerable HTML until each TTL lapses. The
    // price of the default is a cold cache per deploy. Pay it. Pinned by
    // test/workers-cache.test.ts.
    //
    // ⚠️ HOST IS NOT IN THE CACHE KEY: `*.workers.dev` shares entries with the
    // custom domain at the same version (see the deploy gate in README.md).
    // ⚠️ COOKIE IS NOT IN THE CACHE KEY. See src/lib/cache.ts; that is what makes
    // that file load-bearing rather than tidy.
    //
    // COST: this makes normally-free static-asset requests billable (~11 billed
    // requests per page view vs 1), about $0.30 per million page views. Accepted:
    // it buys the elimination of 10-30ms of SSR CPU per view.
    cache: { enabled: true },

    assets: {
      // ⚠️ #79: WITHOUT THIS, THE WORKER NEVER RUNS FOR AN UNMATCHED PATH, so
      // `src/pages/404.astro` never renders. With `runWorkerFirst` unset, a path
      // that matches nothing in the asset manifest gets a bare, empty-body 404
      // from the asset layer. `true` routes EVERY request through the Worker;
      // real static assets still resolve, because the adapter's handler serves
      // them from `env.ASSETS`.
      //
      // ⚠️ DO NOT read "no app `cache-control` header" as PROOF the Worker never
      // ran. A route that runs and throws looks identical (empty body, no app
      // headers): on 2026-09-27 a missing production migration (0019) was chased
      // as a routing fault for hours because of that inference. Check for a thrown
      // query or an unapplied migration too. Whether this setting is still needed
      // has not been re-tested with it off.
      runWorkerFirst: true,
    },

    observability: { enabled: true },

    env: {
      // Astro's client assets. The name `ASSETS` is not arbitrary: the adapter's
      // handler calls `env.ASSETS` (dist/utils/cf-helpers.js). Declared so the
      // binding is visible where the rest of the Worker's surface is; the adapter
      // would add it if absent.
      ASSETS: bindings.assets(),

      // ⚠️ THE POINT OF THIS WORKER'S TOPOLOGY. `worker` is the api Worker's NAME
      // (`name` in apps/api/wrangler.jsonc), not a URL. `env.API.fetch(...)` is
      // dispatched Worker-to-Worker inside Cloudflare: it never crosses the public
      // internet, and the api needs no public route. The browser only ever talks
      // to `web`, so every mutating request is same-origin by construction (which
      // is what makes the api's Origin allowlist in apps/api/src/auth/csrf.ts
      // meaningful).
      API: bindings.worker({ worker: "thinkersjournal-api" }),

      // Brute-force countermeasure for the PUBLIC `POST /internal/purge` (audit
      // 2026-10-06, item #23; see src/lib/purge.ts). Spent ONLY by a FAILED secret
      // check, keyed `purge-fail:<CF-Connecting-IP>`, so the api's authorized
      // purges over the Service Binding never touch it. 5 failures per 60s per IP
      // per location. It does NOT bound log volume (every failure writes a
      // `security: auth_failure` line, plus `rate_limited` once over the limit),
      // nor slow a guess that is right: the secret's entropy is the defense.
      // `period` is 10 or 60 only. `namespace` is the old `namespace_id`: unique
      // across the ACCOUNT, so it continues the api's sequence (1001-1015) rather
      // than restarting and colliding with the api's SIGNUP_LIMITER.
      PURGE_LIMITER: bindings.rateLimit({ namespace: "1016", simple: { limit: 5, period: 60 } }),

      // Security alerting (docs/superpowers/specs/2026-10-07-security-alerting-design.md
      // §2.2 item 4): a CROSS-SCRIPT binding to the api's counter class, used only
      // by POST /internal/purge (src/lib/security-counting.ts). No `exports` or
      // migrations here: the class lives in, and is migrated by, thinkersjournal-api.
      // ⚠️ DEPLOY ORDER: the api must deploy the class (its migration v4) BEFORE
      // this binding deploys, the same kind of first-deploy ordering as the purge
      // hop (apps/api/wrangler.jsonc's `services` comment).
      SECURITY_COUNTER: bindings.durableObject({
        worker: "thinkersjournal-api",
        exportName: "SecurityCounterDO",
      }),

      // The web half of the counting kill switch (spec §3.1): "off" makes the
      // purge page pass a no-op. ⚠️ A dashboard edit can make the NEXT CI DEPLOY
      // ABORT: `cf deploy` 1.1.0 is strict when non-interactive, so a remote
      // conflict stops it where `wrangler deploy` carried on. See
      // docs/runbooks/deploy.md, "`cf deploy` aborts on remote changes".
      SECURITY_COUNTING: bindings.text("on"),

      // Build identity, read by GET /health/build. Cloudflare's version registry
      // fills `id`/`tag`/`timestamp` on every deploy, independent of the git SHA
      // the Worker also exposes via PUBLIC_BUILD_SHA (scripts/build-web.mjs).
      CF_VERSION_METADATA: bindings.versionMetadata(),

      // `PURGE_SECRET` is a Worker SECRET and is deliberately not declared here
      // (it was not in wrangler.jsonc either). Its type is hand-written in
      // worker-configuration.d.ts.
    },
  },
});
