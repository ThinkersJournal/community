// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Installation token for the GitHub App (M3.3c). The App JWT mints a token for ONE named installation: the pinned one for
 * public reads, the author's own for their private ones (M3.5). The token is an opaque `ApiCredential`.
 *
 * ⚠️ THE INSTALLATION IS ALWAYS NAMED BY THE CALLER. The App can be installed by anyone, so "the first installation"
 * would mint a token that reads some stranger's private repositories.
 *
 * All network goes through the guarded door's `api` path (`ctx.fetch(url, { api })`); this file never names global fetch.
 * ⚠️ NO TEXT FROM GITHUB IS EVER CARRIED INTO AN ERROR: a status is named, a body never is (it could echo a token).
 * ⚠️ A FAILED MINT IS NOT CACHED, and two simultaneous callers share one mint (an in-flight promise).
 */
import { ApiCredential, ConnectorError, type FetchCtx, type FetchedPage, type FetchInit } from "@thinkersjournal/shared";

import { GithubAppConfigError, mintAppJwt } from "./github-app-auth";

const API = "https://api.github.com";
/** A cached token is replaced this many seconds before it expires, so a request never carries one about to lapse. */
const REFRESH_MARGIN_SEC = 60;

export interface InstallationAuthOptions {
  /** GITHUB_APP_ID (a plain var). */
  appId: string | undefined;
  /** GITHUB_APP_PRIVATE_KEY (a Worker secret). */
  privateKey: string | undefined;
  /** The installation to mint for. */
  installationId: string | number | undefined;
  /** Seconds since the epoch; injected for tests. */
  now?: () => number;
}

export interface InstallationAuth {
  /** A credential for the named installation. Cached until shortly before it expires. */
  credential(ctx: FetchCtx): Promise<ApiCredential>;
}

interface Cached {
  credential: ApiCredential;
  expiresAtSec: number;
}

function failure(status: number): ConnectorError {
  return new ConnectorError("upstream", `github answered ${status}`, status === 429 || status >= 500);
}

function parse(page: FetchedPage): unknown {
  if (page.status < 200 || page.status >= 300) throw failure(page.status);
  try {
    return JSON.parse(page.body) as unknown;
  } catch {
    throw new ConnectorError("upstream", "github answered unreadable JSON", false);
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function apiInit(jwt: string, method: "GET" | "POST"): FetchInit {
  const api: NonNullable<FetchInit["api"]> = { method, credential: new ApiCredential("Bearer", jwt) };
  if (method === "POST") api.body = "{}";
  return { api, headers: { accept: "application/vnd.github+json" }, allowedTypes: ["application/json"] };
}

/**
 * Whether the App is still installed under `installationId` (an uninstall sends us nothing: there is no webhook). Only a
 * definitive 404 answers false; anything else that is not a 2xx throws, so an outage never revokes anyone.
 */
export async function installationExists(
  ctx: FetchCtx,
  app: { appId: string | undefined; privateKey: string | undefined },
  installationId: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const jwt = await mintAppJwt(app.appId, app.privateKey, nowSec);
  const page = await ctx.fetch(`${API}/app/installations/${encodeURIComponent(installationId)}`, apiInit(jwt, "GET"));
  if (page.status === 404) return false;
  parse(page);
  return true;
}

export function createInstallationAuth(opts: InstallationAuthOptions): InstallationAuth {
  const now = opts.now ?? ((): number => Math.floor(Date.now() / 1000));
  let cached: Cached | undefined;
  let inflight: Promise<ApiCredential> | undefined;

  async function mint(ctx: FetchCtx): Promise<ApiCredential> {
    const jwt = await mintAppJwt(opts.appId, opts.privateKey, now()); // config errors surface BEFORE any request
    const installationId = Number(opts.installationId);
    if (!Number.isSafeInteger(installationId) || installationId <= 0) throw new GithubAppConfigError("GITHUB_PUBLIC_INSTALLATION_ID");
    const body = parse(await ctx.fetch(`${API}/app/installations/${installationId}/access_tokens`, apiInit(jwt, "POST")));
    const token = isRecord(body) ? body["token"] : undefined;
    const expires = isRecord(body) && typeof body["expires_at"] === "string" ? Date.parse(body["expires_at"]) : Number.NaN;
    if (typeof token !== "string" || token === "" || Number.isNaN(expires)) {
      throw new ConnectorError("upstream", "github token answer unreadable", false);
    }
    const credential = new ApiCredential("Bearer", token);
    cached = { credential, expiresAtSec: Math.floor(expires / 1000) };
    return credential;
  }

  return {
    credential(ctx: FetchCtx): Promise<ApiCredential> {
      if (cached !== undefined && now() < cached.expiresAtSec - REFRESH_MARGIN_SEC) return Promise.resolve(cached.credential);
      inflight ??= mint(ctx).finally(() => {
        inflight = undefined;
      });
      return inflight;
    },
  };
}
