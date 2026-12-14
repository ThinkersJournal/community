// SPDX-License-Identifier: MIT OR Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { readRouteManifest, serverBuilt } from "./helpers/route-manifest";

const PAGE = join(import.meta.dirname, "../src/pages/feed.astro");

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}
const code = stripComments(readFileSync(PAGE, "utf8"));

describe("feed.astro", () => {
  it("declares markPrivate (per-viewer, never cacheable) and nothing else", () => {
    expect(code).toContain("markPrivate(");
    expect(code).not.toContain("markPublicCacheable(");
    expect(code).not.toContain("markFeedCacheable(");
  });

  it("forwards the browser cookie to /feed (it is per-viewer)", () => {
    const call = /apiFetch<[^;]*\/feed[^;]*\);/.exec(code);
    expect(call, "feed page does not call /feed").not.toBeNull();
    expect(call![0]).toMatch(/request:\s*Astro\.request/);
  });

  it("redirects a logged-out viewer to /login", () => {
    expect(code).toContain("loginHrefFor(Astro.url)");
  });

  /**
   * ⚠️ THE SAFE-REDIRECT REGRESSION GUARD. `Astro.redirect()` builds its OWN
   * `Response` and does NOT carry `Astro.response.headers` — any `Set-Cookie`
   * the api emitted on this 401 (a stale/expired session can be CLEARED on
   * this reachable path) would be silently dropped, same class of bug
   * login.astro's headers warn about at length.
   * The fix, mirrored from that page: build the 302 by hand and apply
   * cookies to IT, not to `Astro.response.headers`.
   */
  it("⚠️ does NOT use Astro.redirect for the 401 case — builds a manual 302 and applies cookies to it", () => {
    // Negative: the naive, cookie-dropping form is never used for this page's
    // login bounce.
    expect(code).not.toMatch(/Astro\.redirect\(/);
    // Positive, mirroring login.astro's idiom: a
    // hand-built Response with a 302 status and a Location header...
    expect(code).toMatch(/status:\s*302/);
    expect(code).toMatch(/Location:\s*loginHrefFor\(Astro\.url\)/);
    // ...that has cookies applied to IT (the manual redirect), not to
    // Astro.response.headers.
    expect(code).toMatch(/applyCookies\(\s*redirect\.headers/);
  });

  it("links its empty state to /authors discovery", () => {
    expect(code).toContain("/authors");
  });

  it("also offers the public Discover feed from its empty state", () => {
    // One assertion tying href + text to the SAME anchor (not two independent
    // substrings that could match unrelated markup).
    expect(code).toMatch(/<a[^>]*\bhref="\/"[^>]*>\s*browse Discover/);
  });

  it("pages older posts via a ?cursor= link", () => {
    expect(code).toMatch(/\/feed\?cursor=/);
  });

  it("renders tag chips per feed card, linking to /tag/<slug> with encodeURIComponent on the slug (unlike this page's other, unencoded links)", () => {
    // Positive anchor: post.tags is actually mapped, then the exact chip-link
    // shape — encodeURIComponent'd slug, escaped label, never set:html. This
    // page's other hrefs (`/@${post.username}/${post.slug}`) are deliberately
    // NOT encoded (constrained charset today); the NEW chip link must be.
    expect(code).toMatch(/post\.tags\.map\(/);
    expect(code).toMatch(/href=\{`\/tag\/\$\{encodeURIComponent\(t\.slug\)\}`\}/);
    expect(code).toContain("{t.label}");
    expect(code).not.toContain("set:html");
  });

  /**
   * Enumeration fix (board item 59 follow-up). The feed itself stays
   * unfiltered (per-viewer, not a stranger-facing surface) but the byline
   * must not show the raw deleted-user-<uuid> string — same rule as every
   * other byline in this app.
   */
  it("renders an anonymised author's byline as plain 'Deleted user' text, never a link to their now-404ing profile", () => {
    expect(code).toContain("post.authorAnonymised");
    expect(code).toContain("Deleted user");
    // The post-title link (`/@${post.username}/${post.slug}`) is UNCHANGED —
    // only the profile-facing byline branches.
    expect(code).toMatch(/href=\{`\/@\$\{post\.username\}\/\$\{post\.slug\}`\}/);
  });

  it("adopts the chrome + CSP while staying markPrivate", () => {
    expect(code).toMatch(/<BaseLayout\s/);
    expect(code).toContain("setPublicPageCsp(Astro)");
    expect(code).toContain("markPrivate(");
  });
});

describe("built route manifest (when the build is present)", () => {
  it.runIf(serverBuilt)("contains the /feed route", () => {
    expect(readRouteManifest()).toContain('"route":"/feed"');
  });
  it.skipIf(serverBuilt)("SKIPPED: no build output — reachability is E2E + deploy-gate verified", () => {
    expect(serverBuilt).toBe(false);
  });
});
