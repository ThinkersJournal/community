// SPDX-License-Identifier: MIT OR Apache-2.0
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Turnstile resolves `data-error-callback` / `data-timeout-callback` by name
 * when it renders, so the script that defines them must run before `api.js`
 * (see src/scripts/turnstile-error.ts). ⚠️ A SOURCE test: it pins the order of
 * the two tags and the absence of `async`, not the browser's behaviour.
 */
const PAGES = join(import.meta.dirname, "../src/pages");
const API = "challenges.cloudflare.com/turnstile/v0/api.js";

const widgetPages = readdirSync(PAGES, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".astro"))
  .map((file) => ({ file: file.replaceAll("\\", "/"), source: readFileSync(join(PAGES, file), "utf8") }))
  .filter(({ source }) => source.includes(API));

describe("pages that load Turnstile", () => {
  it("are the six known ones (so the cases below cannot pass on an empty list)", () => {
    expect(widgetPages.map((page) => page.file).sort()).toEqual([
      "account/delete-request/resend.astro",
      "dmca/report.astro",
      "dsa-notice.astro",
      "forgot-password.astro",
      "login.astro",
      "signup.astro",
    ]);
  });

  it.each(widgetPages)("$file binds the callbacks before api.js can render the widget", ({ source }) => {
    const tags = source.match(/<script\b[^>]*turnstile\/v0\/api\.js[^>]*>/g) ?? [];
    expect(tags).toHaveLength(1);
    const [tag = ""] = tags;
    expect(tag).toMatch(/\sdefer\b/);
    expect(tag).not.toMatch(/\sasync\b/);
    const init = source.indexOf("initTurnstileErrorHandling();");
    expect(init).toBeGreaterThan(-1);
    expect(init).toBeLessThan(source.indexOf(tag));
  });
});
