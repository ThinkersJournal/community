// SPDX-License-Identifier: MIT OR Apache-2.0
// @ts-check
import cloudflare from "@astrojs/cloudflare";
import { cacheCloudflare } from "@astrojs/cloudflare/cache";
import { defineConfig } from "astro/config";

/**
 * The `web` Worker: server-rendered Astro on Cloudflare, talking to the `api`
 * Worker over the `API` Service Binding (see cloudflare.config.ts + src/lib/api.ts).
 *
 * ⚠️ VERSION NOTES — verified against the INSTALLED astro@7.5.1 /
 * @astrojs/cloudflare@15.0.0, not against tutorials:
 *
 *   • The adapter is built on `@cloudflare/vite-plugin` v2, which runs
 *     `astro dev` inside REAL workerd, so bindings (including the `API` Service
 *     Binding) are the genuine article. There is no `platformProxy` option.
 *   • Configuration is read from `cloudflare.config.ts` ONLY; the adapter's
 *     `configPath` option is gone and a Wrangler config here is not read.
 *   • The build writes `.cloudflare/output/v1/`, not `dist/`.
 *
 * ⚠️ WORKERS CACHE — WHAT M1 TASK 12 STEP 1 ACTUALLY FOUND (2026-07-15).
 * Workers Cache shipped 2026-07-06 and Astro's CDN cache-provider API is
 * flagged EXPERIMENTAL, so every shape below was read out of the INSTALLED
 * packages rather than a blog post. Re-run this on any bump of either.
 * PATH TAKEN: **the provider API** — the manual-header fallback was not needed.
 *
 *   • `@astrojs/cloudflare@15.0.0` exports `cacheCloudflare` from
 *     `@astrojs/cloudflare/cache` (exports map: `"./cache"`, `"./cache/provider"`).
 *     It returns `{ name: "cloudflare", entrypoint: "@astrojs/cloudflare/cache/provider" }`.
 *   • astro@7.0.9 accepts a TOP-LEVEL `cache: { provider }` (base.js:330,
 *     `CacheSchema`). Verified.
 *   • ⚠️ `routeRules` is TOP-LEVEL (base.js:331), **NOT** `experimental.routeRules`.
 *     `experimental` is a zod STRICT object (clientPrerender, contentIntellisense,
 *     chromeDevtoolsWorkspace, svgOptimizer only), so `experimental.routeRules`
 *     would be a hard config ERROR. We set no routeRules: every page here is
 *     session-bearing, and a route rule would cache authed HTML (see below).
 *   • Runtime is `Astro.cache` / `context.cache` (`CacheLike`):
 *       `set(CacheOptions | CacheHint | LiveDataEntry | false)` — merges across calls
 *       `invalidate({ path?, tags? })` — T14's purge hop
 *       `.tags`, `.options`, `.enabled`
 *     `CacheOptions = { maxAge?, swr?, tags?, lastModified?, etag? }`.
 *     ⚠️ `.enabled` is FALSE in `astro dev` — the object exists but no-ops
 *     (`NoopAstroCache`). Cache behaviour is not observable in dev.
 *   • ⚠️ The provider writes **`Cloudflare-CDN-Cache-Control`**, not
 *     `Cache-Control` (RFC 9213 targeted cache control — Cloudflare honours it
 *     and strips it before the browser sees it). It also auto-appends an
 *     `astro-path:<pathname>` tag to `Cache-Tag`. Both pinned in
 *     test/workers-cache.test.ts.
 *
 * ⚠️ NEVER `s-maxage`. `s-maxage`, `must-revalidate` and `proxy-revalidate`
 * SILENTLY DISABLE stale-while-revalidate (RFC 9111 §4.2.4): revalidation goes
 * FOREGROUND and the whole cost lever dies with no error anywhere. VERIFIED at
 * source: the provider builds directives with astro's
 * `buildCacheControlDirectives`, which emits only `public`, `max-age=N` and
 * `stale-while-revalidate=M` — `s-maxage` is not reachable through this API.
 * (On a TARGETED header `max-age` already IS the CDN's lifetime, so `s-maxage`
 * would be redundant as well as harmful.) test/workers-cache.test.ts asserts the
 * emitted bytes so a bump cannot regress it quietly. The helper in
 * src/lib/cache.ts (T13) is the only place TTLs are chosen — do not set cache
 * headers by hand in a page.
 */
export default defineConfig({
  // Every page here is server-rendered: they read the session cookie and call
  // the api per-request, so nothing may be baked at build time.
  output: "server",

  // Turns `Astro.cache.set({ maxAge, swr, tags })` into the
  // `Cloudflare-CDN-Cache-Control` + `Cache-Tag` response headers that the
  // Workers Cache in front of this Worker reads (see cloudflare.config.ts), and
  // `context.cache.invalidate({ tags })` into `cache.purge({ tags })` from
  // `cloudflare:workers` (T14's purge hop). See the version notes above for the
  // verified shapes.
  //
  // ⚠️ THIS LINE IS A SAFETY MECHANISM, not only a feature switch.
  //
  // To turn the cache OFF, set `cache: { enabled: false }` in
  // cloudflare.config.ts. The adapter (15.0.0, dist/cloudflare-config.js) passes
  // that through, and injects `{ enabled: true }` only when this provider is
  // wired and the config has no `cache` block at all.
  //
  // ⚠️ DO NOT REMOVE THIS LINE WHILE cloudflare.config.ts SAYS
  // `cache: { enabled: true }`. The two are COUPLED, and the asymmetry is the
  // whole point:
  //
  //   • Presence of a provider named "cloudflare" here is what sets the
  //     adapter's `needsWorkerCache` (dist/index.js), which makes its request
  //     handler stamp `Cloudflare-CDN-Cache-Control: no-store` on any response
  //     that did NOT opt in via `Astro.cache.set(...)` (dist/utils/response.js).
  //     That is DEFAULT-DENY, and it is why enabling the cache is safe.
  //
  //   • Remove this line but leave the cache enabled, and that stamp disappears.
  //     Pages then emit NO cache directives at all — which is NOT "uncached":
  //     Workers Cache applies RFC 9111 HEURISTIC freshness and stores every 200
  //     for TWO HOURS. Cookie is not in the cache key and does not bypass, so an
  //     authed render would be cached and served to everyone. A mass session
  //     leak, produced by DELETING a line. Nothing would warn you.
  //
  // test/workers-cache.test.ts pins the pair together for exactly this reason.
  cache: { provider: cacheCloudflare() },

  adapter: cloudflare({
    // ⚠️ NOT the default. Left unset, `imageService` is `"cloudflare-binding"`,
    // which makes the adapter declare an `images: { binding: "IMAGES" }` in the
    // Worker config for Cloudflare to auto-provision at deploy. This app has no
    // images at all in M0, so that would be live infrastructure supporting
    // nothing. `passthrough` serves images as-is and declares no binding.
    // Revisit if/when the app actually renders <Image>.
    imageService: "passthrough",
  }),

  // ⚠️ DELIBERATELY NEUTERED — DO NOT REMOVE THIS BLOCK.
  //
  // Global Constraint: sessions live in the `api` Worker's KV (opaque token ->
  // `sess:<sha256(token)>`, see apps/api/src/auth/session.ts). Astro must never
  // own session state, or we would have two competing session stores and two
  // cookies disagreeing about who is logged in.
  //
  // Astro 7 has NO `session: false` switch (`SessionSchema` is an object whose
  // `driver` is merely optional), and @astrojs/cloudflare (15.0.0) does this in its
  // `astro:config:setup` hook:
  //
  //     if (!session?.driver) { session = { driver: sessionDrivers.cloudflareKVBinding(...) } }
  //
  // i.e. leaving `session` unset does NOT mean "off" — it silently opts us into
  // a Cloudflare KV session store AND makes the adapter inject a `SESSION` KV
  // namespace binding into the Worker config, which Cloudflare would then
  // auto-provision at deploy. That is exactly the constraint we are told not to
  // violate.
  //
  // Setting ANY non-KV driver is what actually turns that off: the adapter gates
  // the binding on `usesCloudflareKVSessionDriver(session)`, which compares the
  // driver entrypoint against `unstorage/drivers/cloudflare-kv-binding`. The
  // `memory` driver does not match, so no KV binding is declared and no
  // namespace is provisioned (verified: the built worker.config.json has no
  // `kv` binding). It is also inert by construction — per-isolate,
  // non-persistent, and nothing in this app ever touches `Astro.session`.
  //
  // Spelled as a literal entrypoint rather than the tidier
  // `sessionDrivers.memory()` because Astro 7.0.9's `sessionDrivers` TYPE omits
  // `memory` (and `null`), even though its RUNTIME has them: the value is built
  // by filtering unstorage's `builtinDrivers`, but the shipped .d.ts lists only
  // a subset, so `sessionDrivers.memory()` is a ts(2339) error under
  // `astro check`. This object is precisely what that call returns at runtime
  // (`{ entrypoint: "unstorage/drivers/memory" }`) and matches Astro's own
  // `SessionDriverConfig`, so it type-checks without a suppression. Revisit if
  // the upstream types are fixed.
  session: {
    driver: { entrypoint: "unstorage/drivers/memory" },
  },

  vite: {
    build: {
      // ⚠️ FORCES EVERY BUNDLED <script> EXTERNAL — found while retrofitting
      // new-post.astro's media-upload island onto `setPublicPageCsp`
      // (`script-src 'self'`, no `'unsafe-inline'`).
      //
      // csp.ts's own header claims "Astro bundles <script> into external
      // modules by default, so nothing here needs inline script" — TRUE only
      // for a script chunk that is (a) imported by 2+ pages (Rollup then
      // extracts a shared chunk, which is never eligible for inlining) or (b)
      // ≥4096 bytes once bundled. Astro's `@astro/plugin-scripts`
      // (astro/dist/core/build/plugins/plugin-scripts.js`shouldInlineScriptChunk`)
      // inlines any OTHER script chunk — single-importer AND under 4kb — into
      // the SSR-rendered HTML directly (`internals.inlinedScripts`), `import`
      // or not. Verified against the built manifest: BOTH
      // src/scripts/media-upload.ts (this task, one importer: new-post.astro)
      // AND src/components/Nav.astro's own `<script>` (initNavAuth — Nav is
      // rendered by every page via BaseLayout, but Vite sees Nav.astro's own
      // hoisted script as ONE entry, not one per page that renders it) landed
      // in `inlinedScripts`, which `runtime/server/render/script.js` then
      // renders as a literal `<script type="module">…</script>` with no
      // `src` — exactly what `script-src 'self'` (no nonce, no hash) blocks.
      // That is a LIVE bug on every already-CSP'd page (login.astro,
      // signup.astro, verify-email.astro all render
      // Nav via BaseLayout) predating this task — see the task report.
      //
      // `assetsInlineLimit: 0` is Astro's own documented escape hatch:
      // `shouldInlineAsset` (plugins/util.js) does
      // `Buffer.byteLength(content) < Number(assetsInlineLimit)`, so 0 is
      // never satisfied and every script chunk — regardless of size or
      // importer count — gets emitted as a real `_astro/*.js` file
      // instead. (This also disables base64-inlining for small imported
      // binary assets; this app currently imports none, so that half is a
      // no-op today.)
      assetsInlineLimit: 0,

      // ⚠️ NOT a preference — this DISABLES A BROKEN CODE PATH, and removing it
      // makes `astro build` fail on the second and every later run on Windows
      // with a message that names neither the cause nor the real file:
      //
      //     The property 'options.recursive' is no longer supported. Received true
      //       at Object.rmdirSync (node:fs)
      //       at emptyDir (astro/dist/core/fs/index.js:34)
      //
      // Two upstream defects compound to produce it:
      //   1. `astro build` (via @astrojs/cloudflare -> @cloudflare/vite-plugin)
      //      spawns workerd children and never reaps them. They outlive the
      //      build, are orphaned, and keep open handles on the output. Measured
      //      on adapter 14 (output `dist/`): a clean build leaves 4 behind.
      //   2. Astro's `emptyDir` therefore gets EPERM from `fs.rmSync` on the
      //      locked dir, and its Windows EPERM fallback calls
      //      `fs.rmdirSync(p, { recursive: true })` — which Node 26 REMOVED. So
      //      the fallback throws a different error, masking the EPERM.
      //
      // Astro consults this exact flag before calling the broken function
      // (`core/build/static-build.js`):
      //
      //     if (settings.config?.vite?.build?.emptyOutDir !== false) {
      //       emptyDir(settings.config.outDir, new Set(".git"));
      //     }
      //
      // so `false` means `emptyDir` is never reached. Neither defect is ours to
      // fix. Not re-tested without this workaround on adapter 15.
      //
      // ⚠️ THE OUTPUT IS STILL CLEANED — by `scripts/build-web.mjs`, which IS
      // this package's `build` script (see package.json). It removes
      // `.cloudflare/output` itself before building, and reaps the workerd processes astro leaks
      // afterwards, so the build starts from a genuinely empty directory and
      // leaves nothing holding it. Do not set this back to `true`, and do not
      // bypass the `build` script by running `astro build` directly, or stale
      // output silently survives between builds.
      emptyOutDir: false,
    },
  },
});
