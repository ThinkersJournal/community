// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Build the `web` Worker, and CLEAN UP AFTER THE BUILD. This is `apps/web`'s
 * `build` script — always go through it, never call `astro build` directly.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS EXISTS — a real, reproducible, two-bug interaction. Not superstition.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Plain `astro build` succeeds exactly ONCE on a clean checkout and then fails
 * on EVERY later run, on Windows, with a message that names neither the cause
 * nor even the real file:
 *
 *     The property 'options.recursive' is no longer supported. Received true
 *       at Object.rmdirSync (node:fs)
 *       at emptyDir (astro/dist/core/fs/index.js:34)
 *
 * Two independent upstream defects compound to produce it:
 *
 *   1. `astro build` (via @astrojs/cloudflare -> @cloudflare/vite-plugin) spawns
 *      workerd child processes and NEVER REAPS THEM. They outlive the build,
 *      end up orphaned, and keep open handles on the build output. Measured: a
 *      clean build leaves 4 behind.
 *      (Measured on adapter 14, whose output was `apps/web/dist`; adapter 15
 *      writes `apps/web/.cloudflare/output`. The reaping is kept either way.)
 *   2. Astro's `emptyDir` therefore gets EPERM from `fs.rmSync` on the locked
 *      directory, and its Windows EPERM fallback calls
 *      `fs.rmdirSync(p, { recursive: true })` — which Node 26 REMOVED. The
 *      fallback throws a *different* error, masking the EPERM that caused it.
 *
 * Reproduced deterministically (astro@7.0.9, node v26.5.0, Windows 11):
 *     rm -rf dist; astro build   -> OK,   leaves 4 workerd alive
 *     astro build (immediately)  -> FAILS with the message above
 *
 * Neither half is ours to fix.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS DOES — fix the LEAK, rather than mop up after it
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *   0. (#89 follow-up) FAIL FAST, before touching the output or spawning
 *      anything, if this is a genuine Cloudflare Workers Builds run
 *      (`WORKERS_CI === "1"`, injected by Cloudflare itself — NOT the bare
 *      `CI` var, which this repo's own GitHub Actions CI also sets) with no
 *      `PUBLIC_TURNSTILE_SITE_KEY`. See scripts/turnstile-build-guard.mjs's
 *      header for why THIS is the primary check and not the dummy-token
 *      scan below — a first version of this guard checked only the scan and
 *      would have PASSED the exact build that caused #89.
 *   0b. (build-identity, 2026-09-24) Attempt `git rev-parse --short HEAD` and,
 *      if it succeeds, set `PUBLIC_BUILD_SHA` so Vite inlines it into
 *      `GET /health/build` (src/pages/health/build.ts) — same
 *      build-time-inlined-constant mechanism as `PUBLIC_TURNSTILE_SITE_KEY`.
 *      Printed unconditionally either way; never fabricates a value if git
 *      is unavailable in the real build container (unverified — this repo
 *      has never actually deployed through Workers Builds with this in
 *      place; see health-build.ts's header for what that leaves open).
 *   1. Remove `apps/web/.cloudflare/output` and `.cloudflare/local` (astro's own
 *      emptyDir is disabled via `vite.build.emptyOutDir: false` in
 *      astro.config.mjs, precisely so its broken code path is never reached;
 *      THIS is what cleans the output).
 *   2. Snapshot which workerd processes are already running.
 *   3. Run `astro build`.
 *   4. Kill only the workerd processes that appeared DURING step 3.
 *   5. (#89 follow-up, SECONDARY) If the build succeeded: fail if the output
 *      directory is missing; and, when `PUBLIC_TURNSTILE_SITE_KEY` is set, fail
 *      if the built output still contains the dev/e2e-only Turnstile
 *      `dummy-token` fallback anyway — belt-and-braces for step 0 having passed
 *      but the fallback leaking through some other path (DCE not firing, a
 *      future hardcoded copy).
 *   6. Write `.cloudflare/local/wrangler.json` for `wrangler dev`
 *      (apps/web/scripts/local-wrangler-config.mjs). Local and e2e only.
 *
 * ⚠️ STEP 4 IS SCOPED BY DIFF, AND THAT PRECISION IS THE WHOLE POINT. An earlier
 * version of this script killed every workerd under this repo before building.
 * That silently killed the `api` dev server that playwright.config.ts had
 * started moments earlier on :8788 — the E2E then failed with a baffling
 * `ECONNREFUSED 127.0.0.1:8788` several steps later. Only processes that did not
 * exist before our build can possibly be ours, so only those may be killed.
 * NEVER widen this to "all workerd" or "all workerd in this repo".
 *
 * Because the leak is now cleaned up by the build that caused it, the steady
 * state has zero strays and step 1 always succeeds. If step 1 ever fails, it is
 * a genuine, human-actionable situation (a dev server holding the output, or a leak
 * from a build that was killed mid-flight) and it is reported as such.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  assertNoDummyTokenLeak,
  assertTurnstileKeySetOnDeploy,
} from "../apps/web/scripts/turnstile-build-guard.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..");
const webDir = path.join(repoRoot, "apps", "web");
const outputDir = path.join(webDir, ".cloudflare", "output");
const localDir = path.join(webDir, ".cloudflare", "local");

// ---- 0. Turnstile deploy-build guard (#89 follow-up), PRIMARY check --------
// Runs FIRST, before anything else in this script — see this file's header
// and scripts/turnstile-build-guard.mjs's own header for why this is the
// check that actually closes #89 (a version keyed only on the dummy-token
// scan below would have passed the exact build that broke production).
//
// ⚠️ PRINTED UNCONDITIONALLY, ON EVERY RUN — pass or fail, dev or deploy.
// `assertTurnstileKeySetOnDeploy`'s WORKERS_CI=1 signal is taken from
// Cloudflare's OWN docs, not observed against a real Workers Builds run
// (this repo has never actually been built there with the guard present).
// If that signal is absent, misspelled, or scoped differently than
// documented, the check never fires — silently, indistinguishable from a
// passing build, the SAME failure shape as #89 itself and as this guard's
// own first draft (see turnstile-build-guard.mjs's header). A doc citation
// is a claim; this line is what turns it into an observation the moment it
// first matters — the FIRST real Workers Builds log after CireSnave sets
// the site key is ground truth, read directly, not inferred.
console.log(
  `[build-web] WORKERS_CI=${JSON.stringify(process.env.WORKERS_CI ?? null)} ` +
    `PUBLIC_TURNSTILE_SITE_KEY=${process.env.PUBLIC_TURNSTILE_SITE_KEY ? "(set)" : "(unset)"}`,
);
try {
  assertTurnstileKeySetOnDeploy();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

// ---- 0b. Build-identity SHA (2026-09-24) ------------------------------------
// `git rev-parse --short HEAD` is the one candidate that does not require
// guessing a Workers-Builds-specific env var name — it works the same way in
// local dev, this repo's own GitHub Actions CI, and (if `.git` survives the
// checkout there, which is UNVERIFIED) a real Workers Builds run. Printed
// unconditionally, same discipline as the WORKERS_CI line above: if git is
// ever unavailable in the real deploy container, that becomes visible on the
// first real Workers Builds log instead of silently shipping a fabricated
// value. Never sets PUBLIC_BUILD_SHA on failure — an absent field is honest;
// a placeholder string is not.
let buildSha = null;
try {
  buildSha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
} catch (err) {
  console.error(`[build-web] could not determine git SHA via git rev-parse: ${err.message}`);
}
console.log(`[build-web] PUBLIC_BUILD_SHA=${buildSha ?? "(unavailable)"}`);
if (buildSha !== null) {
  process.env.PUBLIC_BUILD_SHA = buildSha;
}

/** Block synchronously for `ms` without burning CPU. */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * PIDs of workerd processes whose EXECUTABLE lives under this repo.
 *
 * Scoped by executable path so an unrelated Cloudflare project's workerd can
 * never enter the diff in the first place.
 *
 * ⚠️ THE TRAILING SEPARATOR IS THE WHOLE GUARANTEE. A bare
 * `startsWith(repoRoot)` is a STRING prefix test, not a PATH-containment test,
 * so it also matches any SIBLING checkout whose name merely starts with ours —
 * `…\ThinkersJournal-Community-Backup\node_modules\…\workerd.exe` begins with
 * `…\ThinkersJournal-Community`. That would let another project's workerd into
 * the diff and, if it happened to start during our build, get SIGKILLed —
 * exactly what the header promises can never happen. Appending `path.sep`
 * forces the match to land on a directory boundary, which is what "under this
 * repo" actually means.
 */
const repoRootPrefix = repoRoot + path.sep;

function repoWorkerdPids() {
  try {
    if (process.platform === "win32") {
      const out = execFileSync(
        "powershell",
        [
          "-NoProfile",
          "-Command",
          "Get-CimInstance Win32_Process -Filter \"Name='workerd.exe'\" | " +
            "Select-Object ProcessId,ExecutablePath | ConvertTo-Json -Compress",
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      ).trim();
      if (out === "") return new Set();

      // ConvertTo-Json emits a bare object for one match, an array for several.
      const parsed = JSON.parse(out);
      const procs = Array.isArray(parsed) ? parsed : [parsed];
      return new Set(
        procs
          .filter(
            (p) =>
              typeof p.ExecutablePath === "string" &&
              p.ExecutablePath.toLowerCase().startsWith(
                repoRootPrefix.toLowerCase(),
              ),
          )
          .map((p) => p.ProcessId),
      );
    }

    const out = execFileSync("ps", ["-eo", "pid=,args="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const pids = new Set();
    for (const line of out.split("\n")) {
      const match = /^\s*(\d+)\s+(.*)$/.exec(line);
      if (match === null) continue;
      const [, pid, args] = match;
      // Same boundary reasoning as the win32 branch: `repoRootPrefix`, not
      // `repoRoot`, so a sibling checkout sharing our name as a prefix cannot
      // match. (A substring test is the best available here — the repo path can
      // appear anywhere in the command line, not just at its start.)
      if (args.includes("workerd") && args.includes(repoRootPrefix)) {
        pids.add(Number(pid));
      }
    }
    return pids;
  } catch {
    // Enumeration is best-effort: a failure here must not fail the build. The
    // worst case is that we do not reap, i.e. today's upstream behavior.
    return new Set();
  }
}

// ---- 1. Clean the output directory -----------------------------------------
for (const dir of [outputDir, localDir]) {
  if (!fs.existsSync(dir)) continue;
  // ⚠️ TWO conditions, and the second is the subtle one. Windows closes handles
  // asynchronously, so rm can return EPERM briefly; but a SUCCESSFUL rm is also
  // not proof, because a directory with open handles is merely marked
  // "delete-pending" — rm reports success while the entry SURVIVES until the
  // last handle closes. Observed exactly that: rm succeeded, then existsSync
  // stayed true with entries ["server"] for a further second. So success is
  // "the directory is gone", never "rm did not throw".
  const deadline = Date.now() + 10_000;
  let lastError = null;

  for (;;) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    } catch (err) {
      lastError = err;
    }
    if (!fs.existsSync(dir)) break;

    if (Date.now() >= deadline) {
      const detail =
        lastError === null
          ? "rm reported success but the directory survives — Windows delete-pending: a handle is still open"
          : `${lastError.code}: ${lastError.message}`;
      console.error(
        `[build-web] could not remove ${dir}\n` +
          `  ${detail}\n` +
          `  Something holds a handle on it. Almost certainly a 'wrangler dev'\n` +
          `  serving apps/web/.cloudflare/local/wrangler.json, or a workerd leaked by a\n` +
          `  build that was interrupted. Stop the dev server (or kill the stray\n` +
          `  workerd) and re-run.\n` +
          `  (Left to astro, this surfaces as the misleading "options.recursive\n` +
          `  is no longer supported".)`,
      );
      process.exit(1);
    }
    sleepSync(200);
  }
}

// ---- 2. Snapshot pre-existing workerd ---------------------------------------
// Anything in here is someone else's (a running api/web dev server) and is
// therefore off-limits in step 4.
const preExisting = repoWorkerdPids();

// ---- 3. Build ----------------------------------------------------------------
const build = spawnSync("astro", ["build"], {
  cwd: webDir,
  stdio: "inherit",
  shell: true, // resolve the `astro` bin via node_modules/.bin on all platforms
});

// ---- 4. Reap ONLY what our build spawned ------------------------------------
// Runs even when the build fails: a failed build leaks just the same, and
// leaving strays behind would break the NEXT build's step 1.
let reaped = 0;
for (const pid of repoWorkerdPids()) {
  if (preExisting.has(pid)) continue; // not ours — never touch it.
  try {
    process.kill(pid, "SIGKILL");
    reaped++;
  } catch {
    // Already exited on its own: the outcome we wanted.
  }
}
if (reaped > 0) {
  console.log(
    `[build-web] reaped ${reaped} workerd process(es) leaked by astro build ` +
      `(see this script's header)`,
  );
}

// ---- 5. Turnstile dummy-token production guard (#89 follow-up) -------------
// Only worth asking when the build itself succeeded — an incomplete/failed
// build's partial output has nothing meaningful to assert about.
if (build.status === 0) {
  try {
    assertNoDummyTokenLeak(outputDir);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  // ---- 6. The `wrangler dev` config for local runs and e2e ------------------
  // Imported here, not at the top: it needs apps/web's dependencies, and the
  // Turnstile guard above must be able to fail before anything else runs.
  const { writeLocalWranglerConfig } = await import("../apps/web/scripts/local-wrangler-config.mjs");
  console.log(`[build-web] wrote ${writeLocalWranglerConfig(webDir)} (local dev and e2e only)`);
}

process.exit(build.status ?? 1);
