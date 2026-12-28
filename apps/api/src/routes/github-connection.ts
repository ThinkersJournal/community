// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `/connections/github*` (M3.5): link, show and remove the author's own GitHub App installation, and list their private
 * references so a frozen one can be published (POST /references/:id/publish asks for the confirmation).
 *
 * ⚠️ DARK: until linking is configured (`githubLinkConfig`) start and complete answer 404. Disconnect works regardless,
 * so switching the feature off never traps a link.
 */
import { authorizeUrl, exchangeCode, findOwnInstallation, githubLinkConfig, installUrl } from "../auth/github-oauth";
import { readCurrentSession, runMutatingPipeline } from "../auth/pipeline";
import { withClient } from "../db/client";
import { errorResponse } from "../http/errors";
import { createLinkState, installationIdOf, revokeGithubLink, saveLink, takeLinkState } from "../references/github-link";
import { productionFetchCtx } from "../references/guarded-fetch";

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", "cache-control": "private, no-store" },
  });
}

interface PrivateRow {
  id: string;
  title: string | null;
  url: string;
  published_at: Date | null;
}

export async function handleGithubConnection(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const session = await readCurrentSession(env, request, (headers) => errorResponse("UNAUTHORIZED", 401, { headers }));
  if (session instanceof Response) return session;
  const config = githubLinkConfig(env);
  if (config === null) return errorResponse("NOT_FOUND", 404);
  const { linked, rows } = await withClient(env.HYPERDRIVE_FRESH, ctx, async (db) => ({
    linked: (await installationIdOf(db, session.userId)) !== null,
    rows: (
      await db.query<PrivateRow>(
        `SELECT id, snapshot->>'title' AS title, regexp_replace(resource_key, '^github:', '') AS url, published_at
           FROM "references"
          WHERE owner_user_id = $1 AND visibility = 'private' AND revoked_at IS NULL AND snapshot IS NOT NULL
          ORDER BY created_at DESC LIMIT 100`,
        [session.userId],
      )
    ).rows,
  }));
  return json({
    linked,
    installUrl: installUrl(config),
    references: rows.map((r) => ({ id: r.id, title: r.title, source: r.url, published: r.published_at !== null })),
  });
}

export async function handleGithubLinkStart(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const result = await runMutatingPipeline(request, env, ctx, { requireVerifiedEmail: true });
  if (result instanceof Response) return result;
  const config = githubLinkConfig(env);
  if (config === null) return errorResponse("NOT_FOUND", 404);
  const { userId, csrfSecret } = result.session;
  const { state, challenge } = await withClient(env.HYPERDRIVE_FRESH, ctx, (db) => createLinkState(db, userId, csrfSecret, new Date()));
  return json({ authorizeUrl: authorizeUrl(config, state, challenge) });
}

const failed = (reason: "state" | "exchange" | "not_installed" | "taken" | "upstream"): Response =>
  errorResponse("GITHUB_LINK_FAILED", 422, { reason });

export async function handleGithubLinkComplete(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const result = await runMutatingPipeline(request, env, ctx, { requireVerifiedEmail: true });
  if (result instanceof Response) return result;
  const config = githubLinkConfig(env);
  if (config === null) return errorResponse("NOT_FOUND", 404);
  const { userId, csrfSecret } = result.session;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_JSON", 400);
  }
  const { code, state } = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (typeof code !== "string" || code === "" || code.length > 200 || typeof state !== "string" || state === "" || state.length > 200) {
    return errorResponse("INVALID_INPUT", 400, { fields: ["code", "state"] });
  }

  const verifier = await withClient(env.HYPERDRIVE_FRESH, ctx, (db) => takeLinkState(db, userId, csrfSecret, state, new Date()));
  if (verifier === null) return failed("state");
  const credential = await exchangeCode(config, code, verifier);
  if (credential === null) return failed("exchange");
  const own = await findOwnInstallation(productionFetchCtx(), credential);
  if (!own.ok) return failed(own.reason);
  const saved = await withClient(env.HYPERDRIVE_FRESH, ctx, (db) => saveLink(db, userId, own.installationId, own.githubUserId));
  return saved === "linked" ? json({ linked: true }) : failed("taken");
}

export async function handleGithubDisconnect(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const result = await runMutatingPipeline(request, env, ctx);
  if (result instanceof Response) return result;
  await withClient(env.HYPERDRIVE_FRESH, ctx, (db) => revokeGithubLink(db, result.session.userId, new Date()));
  return json({ linked: false });
}
