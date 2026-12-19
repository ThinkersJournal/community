// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * BROWSER -> api authed hop for PUBLISHING A PRIVATE REFERENCE (M3.5). Same pattern as /api/post-reference: forwards the
 * HttpOnly cookie, the browser Origin and the double-submit CSRF token over the Service Binding. Never cached.
 *
 * The reference id travels in the JSON body (`referenceId`, uuid-checked here) and builds the upstream path
 * `/references/<id>/publish`; it is stripped from the forwarded body, which the api validates as `{confirmed}` alone.
 * This hop never sets `confirmed`: the answer, including a 409 CONFIRMATION_REQUIRED, goes back as the api gave it.
 */
import { apiFetch, applyCookies } from "../../lib/api";
import { markPrivate } from "../../lib/cache";

import type { APIRoute } from "astro";

export const prerender = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const POST: APIRoute = async (context) => {
  const headers = new Headers({ "content-type": "application/json" });
  markPrivate({ request: context.request, response: { headers }, cache: context.cache });

  let body: unknown;
  try {
    body = await context.request.json();
  } catch {
    return new Response(JSON.stringify({ code: "INVALID_JSON" }), { status: 400, headers });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return new Response(JSON.stringify({ code: "INVALID_INPUT" }), { status: 400, headers });
  }
  const { referenceId, ...forwarded } = body as Record<string, unknown>;
  if (typeof referenceId !== "string" || !UUID_RE.test(referenceId)) {
    return new Response(JSON.stringify({ code: "INVALID_INPUT", fields: ["referenceId"] }), { status: 400, headers });
  }

  const response = await apiFetch<unknown>(`/references/${encodeURIComponent(referenceId)}/publish`, {
    method: "POST",
    body: forwarded,
    request: context.request,
    origin: context.request.headers.get("Origin") ?? "",
    csrfToken: context.request.headers.get("X-CSRF-Token") ?? "",
  });
  applyCookies(headers, response.setCookies);
  return new Response(response.text, { status: response.status, headers });
};
