// SPDX-License-Identifier: MIT OR Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * M3.5: the browser-to-api hop for publishing a private reference. Source-level pins, the same pattern as
 * report-block-proxies.test.ts (no api Worker runs here). The api route holds the real rules (owner, frozen, explicit
 * `confirmed: true`); this hop only has to forward the session, the origin and the CSRF token, and refuse a bad id early.
 */
const code = readFileSync(join(__dirname, "..", "src", "pages", "api", "reference-publish.ts"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("POST /api/reference-publish", () => {
  it("is markPrivate and forwards cookie, origin and csrf to POST /references/<id>/publish", () => {
    expect(code).toContain("markPrivate(");
    expect(code).toContain("/references/${encodeURIComponent(referenceId)}/publish");
    expect(code).toContain("request: context.request");
    expect(code).toContain('context.request.headers.get("Origin")');
    expect(code).toContain('context.request.headers.get("X-CSRF-Token")');
    expect(code).toContain("applyCookies(");
  });

  it("rejects a non-uuid referenceId before reaching the api, and does not forward the id in the body", () => {
    expect(code).toMatch(/UUID_RE\.test\(referenceId\)/);
    expect(code).toContain("const { referenceId, ...forwarded }");
  });

  it("returns the api answer verbatim, so a 409 CONFIRMATION_REQUIRED reaches the screen untouched", () => {
    expect(code).toContain("new Response(response.text");
    expect(code).not.toMatch(/JSON\.parse\(response\.text\)/);
  });

  it("never invents the confirmation: it does not set confirmed itself", () => {
    expect(code).not.toMatch(/confirmed\s*:\s*true/);
  });
});
