// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The ONLY way this app talks to the `api` Worker.
 *
 * Every call goes over the `API` Service Binding (cloudflare.config.ts), i.e.
 * Worker-to-Worker inside Cloudflare — never over the public internet. The api
 * has no public route; this binding is the whole surface.
 *
 * Two things here are load-bearing and easy to get wrong:
 *
 *  1. COOKIE FORWARDING (browser -> api). `env.API.fetch()` builds a BRAND NEW
 *     request; it does not inherit anything from the request the browser made
 *     to us. If we don't copy the `Cookie` header across, the api sees an
 *     anonymous request and `readSession` returns null — every authenticated
 *     call silently 401s.
 *  2. Set-Cookie PROPAGATION (api -> browser). The api is what mints and clears
 *     the session cookie (`Set-Cookie` on signup/login/logout). That header
 *     lands on the response the api hands back to US; unless we copy it onto
 *     the response Astro returns, the browser never receives the cookie and
 *     login "succeeds" while leaving the user logged out. `Set-Cookie` can also
 *     legitimately appear MORE THAN ONCE, so it must be copied with
 *     `getSetCookie()` / `headers.append` — `headers.set(...)` would collapse
 *     multiple cookies into one malformed value.
 *  3. CLIENT-IP FORWARDING (browser -> api). Same problem as (1) for a
 *     different header: `env.API.fetch()`'s brand-new request also carries no
 *     `CF-Connecting-IP`, so every api rate limiter that reads it saw null and
 *     fell back to "unknown" — in production this collapsed `SEARCH_LIMITER`
 *     into one global bucket shared by every client. `middleware.ts` stashes
 *     the real IP in `clientIpStore` (./client-ip-store.ts) for the lifetime
 *     of the request; `applyClientIpHeader` below reads it back and sets
 *     `CLIENT_IP_HEADER` (`@thinkersjournal/shared`) UNCONDITIONALLY and LAST,
 *     after every other header this function sets, so nothing above —
 *     caller-supplied or otherwise — can inject or override it.
 *
 * ⚠️ WHERE THE BINDING COMES FROM. `env` is imported from `cloudflare:workers`,
 * NOT read off `Astro.locals.runtime.env` — that property was REMOVED in Astro
 * v6 and THROWS on access under the installed astro@7 ("Astro.locals.runtime.env
 * has been removed in Astro v6. Use `import { env } from "cloudflare:workers"`
 * instead."). Most @astrojs/cloudflare tutorials still show the old form; they
 * are wrong for v14. Importing it here also keeps the binding out of the pages,
 * so there is exactly one place to change if it moves again.
 */
import { env } from "cloudflare:workers";

import { isApiErrorBody, type ApiErrorCode } from "@thinkersjournal/shared";

import { applyClientCountryHeader, applyClientIpHeader, clientIpStore } from "./client-ip-store";
import { applyDeviceCookie } from "./device-cookie-forward";
import { resolveOutgoingBody } from "./outgoing-body";

/** What every call through this module returns. */
export interface ApiResponse<T> {
  status: number;
  /**
   * The parsed JSON body, or `null` when the response had no body / a non-JSON
   * body. ⚠️ `null` is NOT an error signal — `POST /auth/logout` answers 200
   * with a genuinely EMPTY body, so a 2xx with `data: null` is a success. Check
   * `status`, never truthiness of `data`. A non-2xx, however, is now ALWAYS the
   * {code, message?} envelope; read it with apiErrorCode().
   */
  data: T | null;
  /**
   * The RAW response body, exactly as the api sent it. The api's plain-text
   * responses (`GET /health` -> "ok", `GET /verify-email` -> "Email verified")
   * have no JSON to parse, so `data` is null for them and this is the only way
   * to see what actually came back.
   */
  text: string;
  /**
   * Every `Set-Cookie` the api emitted, in order. The caller MUST pass these to
   * `applyCookies` (or copy them onto the outgoing response itself) or the
   * session cookie never reaches the browser.
   */
  setCookies: string[];
}

/**
 * The host used for the URL passed to `env.API.fetch`. A Service Binding
 * dispatches on the BINDING, not on DNS, so this hostname is never resolved and
 * never leaves the runtime — but `fetch` still demands a well-formed absolute
 * URL, so we need some origin. It is deliberately NOT a real domain: nothing
 * should be tempted to point it at one.
 *
 * ⚠️ It is NOT the `Origin` header the api's allowlist checks — that is set
 * separately by `apiFetch`'s callers via `origin`. Do not conflate them.
 */
const SERVICE_ORIGIN = "https://api.internal";

/** Options for a single api call. */
export interface ApiFetchOptions {
  method?: string;
  /** Serialized as a JSON body with the matching content-type. */
  body?: unknown;
  /**
   * The incoming browser request. Its `Cookie` header is forwarded verbatim so
   * the api can resolve the session (see point 1 in the file header). Omitting
   * this makes the call anonymous — only correct for genuinely public reads.
   */
  request?: Request;
  /**
   * The incoming browser request, for login, signup and reset ONLY: its device
   * cookie (`__Host-tj_device`, dev `tj_device_dev`), and nothing else from its
   * `Cookie` header, is forwarded (`deviceCookieOnly`), so the api recognises
   * a browser it has seen (security-alerting spec §4.1; final review C-1).
   * Ignored when `request` already forwarded the whole header.
   */
  deviceCookieFrom?: Request;
  /**
   * Value for the `Origin` header, FORWARDED FROM THE BROWSER'S REQUEST:
   *
   *     origin: Astro.request.headers.get("Origin") ?? ""
   *
   * Required for any non-GET, because a Service-Binding request carries no
   * Origin of its own and the api's `checkOrigin` fails closed without one
   * (apps/api/src/auth/csrf.ts).
   *
   * ⚠️ NEVER synthesize this from `Astro.request.url` / `Astro.url.origin`.
   * That is always THIS app's own origin, which is always on the api's
   * allowlist, so it would make `checkOrigin` pass unconditionally for every
   * browser-originating request — laundering the attacker's `Origin: evil.com`
   * into a trusted one. An earlier version of these pages did exactly that and
   * it was a LIVE login-CSRF hole: `POST /auth/login` and `/auth/signup` have
   * no session yet, hence no double-submit token, so `checkOrigin` is their
   * ENTIRE CSRF defense (see the header of apps/api/src/routes/login.ts).
   * Forward what the browser sent and let the api decide; a cross-site POST
   * then correctly 403s at the api.
   *
   * An empty string (browser sent no Origin) is fine and intended, but NOT for
   * the reason it might look like: it does NOT reach `checkOrigin`'s `Referer`
   * fallback. The pages pass `?? ""`, so this option is DEFINED and `apiFetch`
   * sets a present-but-empty `Origin` header — `headers.get("Origin")` on the
   * api side then returns `""`, not null, taking the non-null branch, where
   * `""` is not in the allowlist. The request 403s at the Origin check and the
   * `Referer` fallback is never consulted at all.
   *
   * That is the CORRECT outcome (it fails CLOSED — a browser that sent no
   * Origin on a cross-origin POST cannot mutate anything), and it is why this
   * option is safe to pass through verbatim. Do not "fix" it into an accept
   * path: `?? undefined` here would omit the header and hand the decision to
   * `Referer`, a strictly weaker signal.
   */
  origin?: string;
  /** The api's per-session CSRF token, echoed as `X-CSRF-Token`. */
  csrfToken?: string;
  /**
   * `Idempotency-Key` for `POST /posts` (design 2026-10-13): a retry or a double
   * submit with the same key answers with the first post instead of making a
   * second. Omit it and the request behaves exactly as before.
   */
  idempotencyKey?: string;
  /**
   * A raw body, forwarded UNTOUCHED — no JSON serialization, no content-type.
   *
   * For binary passthrough (`POST /media` takes raw image bytes; see that
   * route's header for why it is not multipart). Mutually exclusive with
   * `body`: setting both would serialize one and drop the other silently —
   * `resolveOutgoingBody` below picks `rawBody` when both are somehow set,
   * which is a fallback for a call that never should have set both, not a
   * feature to rely on.
   *
   * ⚠️ Pass a ReadableStream (`Astro.request.body` / `context.request.body`)
   * rather than buffering: a 15MB upload buffered here would be a 15MB
   * allocation in a 128MB Worker, on top of the one the api makes.
   */
  rawBody?: BodyInit;
}

/**
 * Call the api over the Service Binding.
 *
 * Returns the status, the parsed body (or null), and any `Set-Cookie`s. It does
 * NOT throw on non-2xx: the api's error statuses (401/403/409/429) are all
 * meaningful to the pages, which branch on `status` themselves.
 */
export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<ApiResponse<T>> {
  const { method = "GET", body, request, deviceCookieFrom, origin, csrfToken, rawBody, idempotencyKey } = options;

  const headers = new Headers();

  // (1) Forward the browser's session cookie. Verbatim and whole: the api parses
  // out `tj_session` itself (apps/api/src/auth/session.ts), and re-serializing
  // only invites subtle corruption of the cookie value.
  const cookie = request?.headers.get("Cookie");
  if (cookie !== null && cookie !== undefined) {
    headers.set("Cookie", cookie);
  }
  applyDeviceCookie(headers, deviceCookieFrom);

  // The api's `checkOrigin` allowlist. A Service-Binding request has no Origin
  // unless we set one; without it every non-GET fails closed with a 403.
  if (origin !== undefined) {
    headers.set("Origin", origin);
  }

  if (csrfToken !== undefined) {
    headers.set("X-CSRF-Token", csrfToken);
  }

  if (idempotencyKey !== undefined) {
    headers.set("Idempotency-Key", idempotencyKey);
  }

  // ⚠️ Keyed on `body`, NOT on whether an outgoing body ends up present —
  // `rawBody` must NEVER get a content-type from here. The api sniffs a raw
  // upload's bytes itself (apps/api/src/media/sniff.ts); a caller-declared
  // content-type would only be something to (mis)trust.
  if (body !== undefined) {
    headers.set("content-type", "application/json");
  }

  // (3) The client's real IP (see point 3 in the file header). LAST, after
  // every header above, and UNCONDITIONAL: `applyClientIpHeader` deletes any
  // pre-existing value before (re)setting it, so nothing set above can
  // inject or override it.
  applyClientIpHeader(headers, clientIpStore.getStore()?.clientIp ?? null);
  applyClientCountryHeader(headers, clientIpStore.getStore()?.clientCountry ?? null);

  // `body` (JSON) and `rawBody` (passthrough) are mutually exclusive; rawBody
  // wins if both are somehow set, and the type comment says not to. Pulled
  // into its own pure function (src/lib/outgoing-body.ts) so it has a real
  // unit test — this file imports `cloudflare:workers`, so IT cannot.
  const outgoingBody = resolveOutgoingBody(body, rawBody);

  // THE Service-Binding hop: dispatched Worker-to-Worker, never over the wire.
  //
  // ⚠️ NO `duplex: "half"`, AND THAT WAS VERIFIED, NOT ASSUMED. Node's
  // undici-based fetch (and the browser's) requires `duplex: "half"` the
  // instant `body` is a `ReadableStream`, per the Fetch spec's half-duplex
  // mode — but workerd's `Fetcher.fetch()` type (this file's generated
  // `RequestInit`) has no `duplex` field at all, and a streamed `rawBody`
  // (media-upload.ts passing `context.request.body` straight through) was
  // hand-tested end-to-end against real `wrangler dev` (see the task report):
  // the upload succeeded with no init option beyond what is typed here.
  // workerd has supported a streamed request body natively since before the
  // Fetch spec added this requirement for browsers/Node, so there is nothing
  // to opt into. If a future workerd version starts throwing the same
  // "duplex option is required" TypeError, add it here — WITH a comment
  // naming that error, per this file's own rule for undocumented options.
  const response = await env.API.fetch(`${SERVICE_ORIGIN}${path}`, {
    method,
    headers,
    ...(outgoingBody !== undefined && { body: outgoingBody }),
  });

  // The body can only be consumed ONCE, so read it as text and parse from that
  // string — calling `.json()` here would make `text` unreadable afterwards.
  const text = await response.text();

  return {
    status: response.status,
    data: parseJson<T>(text),
    text,
    // (2) `getSetCookie()` preserves MULTIPLE Set-Cookie headers as distinct
    // entries; `headers.get("Set-Cookie")` would join them with ", " into one
    // unparseable string.
    setCookies: response.headers.getSetCookie(),
  };
}

/**
 * Parse a JSON body, tolerating the ones that aren't.
 *
 * ⚠️ Never assume a 2xx carries JSON. `POST /auth/logout` and
 * `POST /auth/logout-all` return 200 with an EMPTY body, and `GET /health` /
 * `GET /verify-email` return plain text — `response.json()` throws on all of
 * them ("Unexpected end of JSON input"), which would turn a successful logout
 * into a 500. Returns null instead; callers branch on `status`.
 */
function parseJson<T>(text: string): T | null {
  if (text === "") {
    return null;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/**
 * The api's error `code` for a non-2xx response, or null for a 2xx / a body
 * that is not the envelope.
 *
 * ⚠️ Branch on THIS, never on `message` and never on the status alone: 403 is
 * both "cross-site origin" (FORBIDDEN) and "verify your email first"
 * (EMAIL_NOT_VERIFIED), and the pages must tell them apart. See the envelope
 * contract in packages/shared/src/errors.ts.
 */
export function apiErrorCode(response: ApiResponse<unknown>): ApiErrorCode | null {
  if (response.status < 400) return null;
  return isApiErrorBody(response.data) ? response.data.code : null;
}

/**
 * Copy the api's `Set-Cookie`s onto the response Astro is about to return, so
 * the browser actually receives them (see point 2 in the file header).
 *
 * `append`, never `set`: the api may emit more than one cookie, and each needs
 * its own header line.
 *
 * The cookie's own attributes (`HttpOnly; Secure; SameSite=Lax; Domain=...`)
 * are chosen by the api and passed through untouched — do not rewrite them
 * here. In particular `HttpOnly` is why the session cookie (`tj_session`) is
 * invisible to page JS, and the CSRF token is delivered as HTML instead
 * (see src/pages/new-post.astro).
 */
export function applyCookies(headers: Headers, setCookies: string[]): void {
  for (const cookie of setCookies) {
    headers.append("Set-Cookie", cookie);
  }
}
