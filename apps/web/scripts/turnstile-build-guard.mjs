// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * THE TURNSTILE DEPLOY-BUILD GUARD (#89 follow-up).
 *
 * CireSnave's ruling, verbatim: "A production build containing dummy-token
 * should fail."
 *
 * ⚠️ THIS IS THE GUARD ONLY — NOT THE #89 FIX. Setting
 * `PUBLIC_TURNSTILE_SITE_KEY` on the deploy build is CireSnave's own
 * Cloudflare dashboard action; this script does not attempt it and cannot
 * substitute for it. What THIS closes is the NEXT failure of the same
 * shape: `signup.astro` and `forgot-password.astro` fall back to a visible,
 * always-pass `<input value="dummy-token">` field whenever
 * `PUBLIC_TURNSTILE_SITE_KEY` is unset at build time — correct and required
 * for local dev and CI (a domain-locked real widget cannot render in a
 * headless browser), but if the deploy build EVER ships that fallback, bot
 * defense on signup and password reset is silently gone in production,
 * indistinguishable from a working form until someone actually submits it —
 * exactly what happened in #89.
 *
 * ⚠️⚠️ FIRST DRAFT OF THIS FILE WAS WRONG, AND THE BUG IS WORTH RECORDING.
 * It keyed EVERYTHING — including the "is this actually the deploy build"
 * question — off `PUBLIC_TURNSTILE_SITE_KEY` itself: "if the key is set,
 * `dist/` must not contain dummy-token." That statement is TRUE and the
 * measurements behind it were real (esbuild does DCE the fallback branch
 * when the key is a build-time-inlined constant) — but it is vacuously
 * satisfied whenever the key is ABSENT, which is EXACTLY #89's failure
 * mode: the key was never set on the deploy build at all. Traced end to
 * end (PM review, verified): that version of this guard would have PASSED
 * the exact build that broke production. A check gated on configuration
 * that might itself be missing inherits the same failure mode as the thing
 * it guards — the same lesson #89 taught one level up, and neither this
 * file's own first-draft tests nor a straightforward review would have
 * shown it, because a vacuously-true guard looks identical to a passing one.
 *
 * ⚠️ THE FIX: a signal that says "this IS the deploy build" INDEPENDENTLY of
 * whether its configuration is correct — not introduced here, but OBSERVED.
 * Cloudflare Workers Builds injects `WORKERS_CI=1` on every build it runs
 * (https://developers.cloudflare.com/workers/ci-cd/builds/configuration/,
 * "Changing build behaviour when run on Workers Builds versus locally" is
 * its documented purpose) — distinct from the bare `CI` var, which GitHub
 * Actions ALSO sets, so `CI` alone cannot tell a Workers Builds deploy apart
 * from this repo's own GitHub Actions CI. `WORKERS_CI` is Cloudflare's own,
 * automatically stamped, not something anyone here configures or could
 * forget to set — which is the property `PUBLIC_TURNSTILE_SITE_KEY` does
 * NOT have (CireSnave forgetting to set exactly that is #89). So the
 * PRIMARY assertion is now: on a Workers Builds run, the site key MUST be
 * present, full stop — a production build without it is a failed build, by
 * CireSnave's own ruling. The dummy-token scan is now the SECONDARY,
 * belt-and-braces check for a DIFFERENT residual risk (the DCE not firing,
 * or someone hardcoding the literal string later) — it can only ever fire
 * once the primary check has already confirmed the key is present.
 *
 * ⚠️ VERIFIED EMPIRICALLY THAT THE DCE CLAIM IS TRUE, not assumed: a
 * production-shaped build (`PUBLIC_TURNSTILE_SITE_KEY` set) esbuild-minifies
 * `turnstileSiteKey ? <real widget> : <dummy fallback>` down to ONLY the
 * true branch once the condition is a build-time-inlined non-empty string
 * constant — `dummy-token` does not appear anywhere under `dist/` in that
 * build. Built WITHOUT the key (the normal dev/CI path), it appears in
 * exactly the five compiled chunks of the pages that render the fallback
 * (dsa-notice, forgot-password, login, resend, signup; login's is its
 * challenge render, 2026-10-11 — this line used to say "the two expected
 * compiled chunks (signup, forgot-password)", already stale). Both observed
 * directly, which is also the SECONDARY check's own positive/negative
 * control — see test/turnstile-build-guard.node.test.ts.
 *
 * ⚠️✅ `WORKERS_CI` CONFIRMED REAL, 2026-09-24, Workers Builds ID
 * `8cb3ff12-16fd-4cb4-a0eb-536dd1722a15` — this stopped being a doc citation
 * today. CireSnave read the deploy log (dashboard-only; not reachable via
 * the check-run API — its `text` field is empty) and quoted this repo's own
 * unconditional log line from build-web.mjs's step 0 verbatim:
 *
 *     10:15:17.602  [build-web] WORKERS_CI="1" PUBLIC_TURNSTILE_SITE_KEY=(set)
 *
 * `WORKERS_CI` is exactly `"1"`, the literal value `assertTurnstileKeySetOnDeploy`
 * compares against below — so the PRIMARY check was not merely present in
 * source, it EXECUTED, on the real build that finally shipped the real site
 * key. Until this confirmation, "a production build without the site key is
 * a failed build" was an assertion that might never once have fired, gated
 * entirely on a variable nobody with dashboard access had looked at — which
 * would have left the dummy-token scan below as the only check actually
 * running. It does not need re-confirming on every future build; Cloudflare
 * stamping this variable is not something this repo's own code could
 * silently stop being true for, the way a hand-set site key could.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Every occurrence of `dummy-token` under `distDir`, as paths relative to it.
 * Empty array means clean. Scans EVERY file in the build output except source
 * maps (`*.map`): adapter 15's build emits them beside each server chunk with
 * the original page source inside, so they contain the literal even when the
 * fallback branch was eliminated from the code (seen 2026-12-14 on a keyed
 * build: every `.mjs` clean, six `.mjs.map` files matching). A map beside the
 * server chunks is neither executed nor served; a map under an `assets/`
 * directory IS served, so it is scanned like any other file. A curated extension allowlist is exactly the shape of guard that misses the one
 * asset type nobody thought to add (the hidden-at-read-guard/DMCA-phone
 * guards in this codebase make the identical choice, for the identical
 * reason). A file that cannot be read as UTF-8 (a font, an image) simply
 * cannot contain this ASCII literal meaningfully and is skipped.
 *
 * ⚠️ `readdirSync(dir, { withFileTypes: true })`, NOT a separate `statSync`
 * per entry — CodeQL flagged the earlier two-call form as a TOCTOU
 * (check-then-act: `statSync` decides "is this a directory", then a LATER,
 * separate `readFileSync` acts on that same path). Getting the file-type
 * from the SAME `readdirSync` call that names the entry removes that extra
 * race window entirely, matching the identical pattern
 * test/dmca-phone-only-on-dmca-page.node.test.ts's own walker already uses.
 * The remaining gap — the file changing between this dirent snapshot and
 * the `readFileSync` below — is handled the way CodeQL wants a TOCTOU
 * handled: not avoided, but TOLERATED, by the try/catch already there.
 */
/** True when any path segment is `assets`: the served tree, where a map IS fetchable. */
function isUnderAssets(relPath) {
  return relPath.split(/[\\/]/).slice(0, -1).includes("assets");
}

export function findDummyTokenLeak(distDir) {
  const offenders = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (entry.name.endsWith(".map") && !isUnderAssets(relative(distDir, full))) continue;
      let text;
      try {
        text = readFileSync(full, "utf8");
      } catch {
        continue;
      }
      if (text.includes("dummy-token")) {
        offenders.push(relative(distDir, full).replace(/\\/g, "/"));
      }
    }
  };
  walk(distDir);
  return offenders;
}

/**
 * THE PRIMARY CHECK. Throws if `env.WORKERS_CI === "1"` (this really is a
 * Cloudflare Workers Builds run) AND `env.PUBLIC_TURNSTILE_SITE_KEY` is
 * unset/empty. A no-op everywhere else — local dev, this repo's own GitHub
 * Actions CI (which sets `CI` but not `WORKERS_CI`), and a genuinely
 * misconfigured local `WORKERS_CI=1` experiment all fall through silently
 * by design; a false positive here would train someone to bypass it, which
 * is worse than not having it.
 *
 * @param {Record<string, string | undefined>} [env] See
 *   `assertNoDummyTokenLeak`'s identical parameter doc for why this is a
 *   plain string-map type, not `NodeJS.ProcessEnv`.
 */
export function assertTurnstileKeySetOnDeploy(env = process.env) {
  if (env.WORKERS_CI !== "1") return;
  const siteKey = env.PUBLIC_TURNSTILE_SITE_KEY;
  if (siteKey !== undefined && siteKey !== "") return;

  throw new Error(
    "[turnstile-build-guard] WORKERS_CI=1 (this IS a Cloudflare Workers " +
      "Builds run) but PUBLIC_TURNSTILE_SITE_KEY is unset. This is #89: " +
      "without it, signup.astro/forgot-password.astro silently ship their " +
      "dev/e2e dummy-token Turnstile fallback — bot defense on signup and " +
      "password reset goes dark in production with no visible symptom " +
      "until someone actually abuses the form. CireSnave's ruling: a " +
      "production build without the key is a failed build. Set " +
      "PUBLIC_TURNSTILE_SITE_KEY on this Workers Builds project's " +
      "environment variables (Cloudflare dashboard) and rebuild — this is " +
      "not something the build script can fix for you.",
  );
}

/**
 * THE SECONDARY CHECK. Throws if `distDir` does not exist (on every run: a
 * moved output directory must not turn this into a scan of nothing), or if it
 * leaks `dummy-token` AND
 * `env.PUBLIC_TURNSTILE_SITE_KEY` is a non-empty string — i.e. the build
 * declared itself production-shaped by the ONE mechanism the app's own
 * pages already read (`turnstileSiteKey ? real : dummy` in each `.astro`
 * file). A no-op when the key is unset: that is the legitimate dev/CI/e2e
 * path, and nothing here may reject it. ⚠️ Deliberately independent of
 * `WORKERS_CI` — this is a fallback for "the key was set correctly but the
 * fallback still leaked anyway" (DCE not firing, a future hardcoded copy of
 * the string), not a restatement of the primary check above.
 *
 * @param {string} distDir
 * @param {Record<string, string | undefined>} [env] Deliberately a PLAIN
 *   string-map type, not `NodeJS.ProcessEnv` — this repo's own
 *   Worker type declarations augment that global with Worker-specific
 *   REQUIRED keys (`PURGE_SECRET` etc.) that have nothing to do with this
 *   check and would make a bare `process.env` default untypeable from a
 *   caller passing a minimal test fixture.
 */
export function assertNoDummyTokenLeak(distDir, env = process.env) {
  if (!existsSync(distDir)) {
    throw new Error(
      `[turnstile-build-guard] the build output directory ${distDir} does not exist, so nothing was scanned. ` +
        "The build's output moved: point scripts/build-web.mjs at it.",
    );
  }

  const siteKey = env.PUBLIC_TURNSTILE_SITE_KEY;
  if (siteKey === undefined || siteKey === "") return;

  const offenders = findDummyTokenLeak(distDir);
  if (offenders.length === 0) return;

  throw new Error(
    "[turnstile-build-guard] PUBLIC_TURNSTILE_SITE_KEY is set (this build " +
      "declares itself production-shaped), but the built output still " +
      "contains the dev/e2e-only \"dummy-token\" Turnstile fallback:\n" +
      offenders.map((o) => `  - ${o}`).join("\n") +
      "\nThis is the exact shape of #89 (signup + password reset shipped " +
      "with bot defense silently disabled). CireSnave's ruling: a " +
      "production build containing dummy-token must fail, not ship. Do " +
      "not disposition this away — find why the dummy branch survived " +
      "with a real site key present.",
  );
}
