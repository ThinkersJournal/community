// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * GitHub user authorisation, used once, to prove which installation belongs to the person linking it (M3.5, design B).
 *
 * ⚠️ AN `installation_id` FROM A URL IS NEVER READ: anyone can type one. The only installation that can be linked is the
 * one GitHub lists for the authorising user AND that sits on that user's own personal account. An organisation
 * installation is never linked (read on one of its repositories would otherwise become a token for all of them).
 * ⚠️ THE USER TOKEN IS USED FOR TWO READS AND DROPPED: never stored, never logged. Neither is the client secret.
 *
 * The code exchange is a constant-URL fetch here, like Turnstile, outside the reference fetch door (no user-chosen part).
 * `redirect: "manual"` because Workers have no "error": any non-200 is a failure.
 */
import { ApiCredential, type FetchCtx, type FetchedPage } from "@thinkersjournal/shared";

const TOKEN_URL = "https://github.com/login/oauth/access_token";
const API = "https://api.github.com";
const TIMEOUT_MS = 10_000;

export interface GithubLinkConfig {
  clientId: string;
  clientSecret: string;
  /** The App's URL name, for the install page. */
  slug: string;
}

/** null unless EVERY setting linking needs is present, the connector's own three included: otherwise linking is off. */
export function githubLinkConfig(env: Env): GithubLinkConfig | null {
  const { GITHUB_APP_CLIENT_ID: clientId, GITHUB_APP_CLIENT_SECRET: clientSecret, GITHUB_APP_SLUG: slug } = env;
  if (!clientId || !clientSecret || !slug) return null;
  if (!env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY || !env.GITHUB_PUBLIC_INSTALLATION_ID) return null;
  return { clientId, clientSecret, slug };
}

export function authorizeUrl(config: GithubLinkConfig, state: string, challenge: string): string {
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

export function installUrl(config: GithubLinkConfig): string {
  return `https://github.com/apps/${encodeURIComponent(config.slug)}/installations/new`;
}

/** The user's token, or null on any failure. */
export async function exchangeCode(
  config: GithubLinkConfig,
  code: string,
  verifier: string,
  fetchImpl: (url: string, init: RequestInit) => Promise<Response> = (url, init) => fetch(url, init),
): Promise<ApiCredential | null> {
  try {
    const res = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: config.clientId, client_secret: config.clientSecret, code, code_verifier: verifier }),
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status !== 200) return null;
    const body: unknown = await res.json();
    const token = isRecord(body) ? body["access_token"] : undefined;
    return typeof token === "string" && token !== "" ? new ApiCredential("Bearer", token) : null;
  } catch {
    return null;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isId(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0;
}

export type OwnInstallation =
  | { ok: true; installationId: number; githubUserId: number }
  | { ok: false; reason: "not_installed" | "upstream" };

async function read(ctx: FetchCtx, path: string, credential: ApiCredential): Promise<unknown> {
  const page: FetchedPage = await ctx.fetch(`${API}${path}`, {
    api: { method: "GET", credential },
    headers: { accept: "application/vnd.github+json" },
    allowedTypes: ["application/json"],
  });
  if (page.status !== 200) throw new Error(`github answered ${page.status}`);
  return JSON.parse(page.body) as unknown;
}

/** The installation on the authorising user's OWN account. */
export async function findOwnInstallation(ctx: FetchCtx, credential: ApiCredential): Promise<OwnInstallation> {
  try {
    const me = await read(ctx, "/user", credential);
    const myId = isRecord(me) ? me["id"] : undefined;
    if (!isId(myId)) return { ok: false, reason: "upstream" };
    const listed = await read(ctx, "/user/installations?per_page=100", credential);
    const all = isRecord(listed) && Array.isArray(listed["installations"]) ? (listed["installations"] as unknown[]) : null;
    if (all === null) return { ok: false, reason: "upstream" };
    for (const item of all) {
      const account = isRecord(item) ? item["account"] : undefined;
      if (!isRecord(item) || !isRecord(account)) continue;
      if (account["type"] === "User" && account["id"] === myId && isId(item["id"])) {
        return { ok: true, installationId: item["id"], githubUserId: myId };
      }
    }
    return { ok: false, reason: "not_installed" };
  } catch {
    return { ok: false, reason: "upstream" };
  }
}
