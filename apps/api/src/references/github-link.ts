// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The stored side of a GitHub installation link (M3.5): the pending authorisation, the link, and its revocation.
 *
 * ⚠️ A STATE IS BOUND TO THE SESSION THAT STARTED IT: what is stored is a hash of the state AND the session's CSRF
 * secret, so a state lured into another browser matches nothing. It is single use.
 * ⚠️ REVOKING STAMPS `revoked_at` on the author's private references; `purgeRevokedPrivate` deletes their content 30 days
 * later (PM ruling Q4-A).
 */
import { createInstallationAuth, installationExists } from "./github-installation-auth";

import type { GithubEnv } from "./registry";
import type { ApiCredential, FetchCtx } from "@thinkersjournal/shared";
import type { Client } from "pg";

export const LINK_STATE_TTL_MS = 10 * 60 * 1000;
/** Links checked against GitHub per daily run. */
export const UNINSTALL_CHECK_BATCH = 200;

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

function random(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

const stateHash = async (state: string, sessionSecret: string): Promise<string> =>
  base64Url(await sha256(`${state}.${sessionSecret}`));

/** Store a new pending authorisation; returns the state and the PKCE S256 challenge to send to GitHub. */
export async function createLinkState(
  db: Client,
  userId: string,
  sessionSecret: string,
  now: Date,
): Promise<{ state: string; challenge: string }> {
  const state = random();
  const verifier = random();
  await db.query("DELETE FROM github_link_states WHERE user_id = $1 OR expires_at <= $2", [userId, now]);
  await db.query("INSERT INTO github_link_states (state_hash, user_id, code_verifier, expires_at) VALUES ($1, $2, $3, $4)", [
    await stateHash(state, sessionSecret),
    userId,
    verifier,
    new Date(now.getTime() + LINK_STATE_TTL_MS),
  ]);
  return { state, challenge: base64Url(await sha256(verifier)) };
}

/** Spend the state. The verifier, or null when it is unknown, expired, or from another account or session. */
export async function takeLinkState(db: Client, userId: string, sessionSecret: string, state: string, now: Date): Promise<string | null> {
  const { rows } = await db.query<{ code_verifier: string }>(
    "DELETE FROM github_link_states WHERE state_hash = $1 AND user_id = $2 AND expires_at > $3 RETURNING code_verifier",
    [await stateHash(state, sessionSecret), userId, now],
  );
  return rows[0]?.code_verifier ?? null;
}

export async function installationIdOf(db: Client, userId: string): Promise<string | null> {
  const { rows } = await db.query<{ installation_id: string }>("SELECT installation_id FROM github_installations WHERE user_id = $1", [userId]);
  return rows[0]?.installation_id ?? null;
}

/** "taken" when another account already holds this installation. */
export async function saveLink(db: Client, userId: string, installationId: number, githubUserId: number): Promise<"linked" | "taken"> {
  const { rowCount } = await db.query(
    `INSERT INTO github_installations (user_id, installation_id, github_user_id)
     SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM github_installations WHERE installation_id = $2 AND user_id <> $1)
     ON CONFLICT (user_id) DO UPDATE SET installation_id = EXCLUDED.installation_id, github_user_id = EXCLUDED.github_user_id, created_at = now()`,
    [userId, installationId, githubUserId],
  );
  return rowCount === 1 ? "linked" : "taken";
}

export async function revokeGithubLink(db: Client, userId: string, now: Date): Promise<void> {
  await db.query("DELETE FROM github_installations WHERE user_id = $1", [userId]);
  await db.query(
    `UPDATE "references" SET revoked_at = $2, updated_at = $2
      WHERE owner_user_id = $1 AND visibility = 'private' AND revoked_at IS NULL`,
    [userId, now],
  );
}

/**
 * A repository taken out of the installation: revoke the copies captured from it, like a disconnect (pm-web, 2026-12-28).
 * Each repository with a live private copy is asked for with the installation's own token; only a definitive 404 revokes,
 * so a rename (which redirects) and an outage revoke nothing.
 */
export async function revokeRemovedRepositories(
  db: Client,
  userId: string,
  ctx: FetchCtx,
  credential: ApiCredential,
  now: Date,
): Promise<number> {
  const { rows } = await db.query<{ slug: string }>(
    `SELECT DISTINCT split_part(substr(resource_key, 8), '#', 1) AS slug FROM "references"
      WHERE owner_user_id = $1 AND kind = 'github' AND visibility = 'private' AND revoked_at IS NULL`,
    [userId],
  );
  let removed = 0;
  for (const { slug } of rows) {
    const page = await ctx.fetch(`https://api.github.com/repos/${slug}`, {
      api: { credential },
      headers: { accept: "application/vnd.github+json" },
      allowedTypes: ["application/json"],
    });
    if (page.status !== 404) continue;
    await db.query(
      `UPDATE "references" SET revoked_at = $3, updated_at = $3
        WHERE owner_user_id = $1 AND kind = 'github' AND visibility = 'private' AND revoked_at IS NULL
          AND split_part(substr(resource_key, 8), '#', 1) = $2`,
      [userId, slug, now],
    );
    removed += 1;
  }
  return removed;
}

/**
 * Daily: revoke the links whose App was uninstalled on GitHub's side, and the copies from repositories taken out of an
 * installation. A failed check revokes nothing.
 */
export async function revokeUninstalled(db: Client, env: GithubEnv, ctx: FetchCtx, now: Date): Promise<number> {
  const app = { appId: env.GITHUB_APP_ID, privateKey: env.GITHUB_APP_PRIVATE_KEY };
  if (!app.appId || !app.privateKey) return 0;
  const { rows } = await db.query<{ user_id: string; installation_id: string }>(
    "SELECT user_id, installation_id FROM github_installations ORDER BY random() LIMIT $1",
    [UNINSTALL_CHECK_BATCH],
  );
  let revoked = 0;
  for (const row of rows) {
    try {
      if (await installationExists(ctx, app, row.installation_id)) {
        const auth = createInstallationAuth({ ...app, installationId: row.installation_id });
        await revokeRemovedRepositories(db, row.user_id, ctx, await auth.credential(ctx), now);
        continue;
      }
      await revokeGithubLink(db, row.user_id, now);
      revoked += 1;
    } catch (err) {
      console.error("references: installation check failed", err);
    }
  }
  return revoked;
}
