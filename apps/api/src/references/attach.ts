// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `attachReference`: the server function the M3.4 picker will call (spec 2 and 4.1/4.2). Given a post and a URL it
 * identifies the connector, reuses a fresh stored `"references"` row or resolves the URL once, and stores the use with a
 * fresh token.
 *
 * ⚠️ IT NEVER THROWS AND NEVER LOSES THE POST. A reference is an enhancement. The post is already saved when this is
 * called, and any failure (a blocked target, a timeout, a bad page, a rate limit, our own bug) comes back as a typed
 * `{ ok: false, reason }` for the caller to show fixed copy for; the author's URL then simply stays an ordinary link.
 * An unexpected error is logged (the reason is "internal"), never swallowed.
 *
 * ⚠️ THE NETWORK CALL IS OUTSIDE THE TRANSACTION. `resolve` can take 5 seconds; holding a row lock across it would
 * stall every other writer of the post. The transaction wraps only the writes, and it takes the post row's lock
 * (`FOR UPDATE`) so the 10-reference cap holds under concurrent attaches (a count taken before the lock is only an early
 * out that saves a fetch).
 *
 * LIMITS (values documented here, bindings added by the wiring PR):
 *   - per user: `ATTACH_LIMIT_PER_MINUTE` attaches per minute, through the injected limiter (a Workers rate-limit
 *     binding in production, keyed on the author's id). Conservative: a person adds a handful of cards a minute at most,
 *     and each attach can cost an outbound fetch.
 *   - per post: `MAX_REFERENCES_PER_POST` (10).
 *   - per origin: see origin-limit.ts; it lives in the `ctx.fetch` the caller passes in. The route
 *     (src/routes/post-references.ts) wraps the production door with it (`REF_ORIGIN_LIMITER`), so both limits apply.
 */
import { ConnectorError, MAX_REFERENCES_PER_POST, type FetchCtx, type Identified, type Resolved } from "@thinkersjournal/shared";

import { isUniqueViolation } from "../db/errors";
import { POST_NOT_UNDER_MODERATION_SQL } from "../moderation/post-moderation-sql";
import { OriginRateLimitedError, type LimiterLike } from "./origin-limit";
import { defaultRegistry, type Registry } from "./registry";

import type { Connector } from "./connector";

import type { Client } from "pg";

/** Suggested per-user limit for the wiring PR's binding. */
export const ATTACH_LIMIT_PER_MINUTE = 10;
/** A stored row younger than this is reused instead of resolving again (spec 4.1: "the type's window"; web: a day). */
export const FRESH_WINDOW_MS = 24 * 60 * 60 * 1000;

const TOKEN_ATTEMPTS = 5;
const TOKEN_LENGTH = 12;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export type AttachFailure =
  | "invalid_url"
  | "unsupported"
  | "blocked_target"
  | "not_found"
  | "too_large"
  | "timeout"
  | "upstream"
  | "rate_limited"
  | "too_many_references"
  | "post_not_found"
  | "under_moderation"
  | "internal";

export type AttachResult = { ok: true; token: string; referenceId: string; reused: boolean } | { ok: false; reason: AttachFailure };

export interface AttachDeps {
  /** The guarded door (optionally wrapped by `withOriginLimit`). Never the global fetch. */
  ctx: FetchCtx;
  /** Per-user attach limiter. Omitted = unlimited (tests); production always passes one. */
  limiter?: LimiterLike;
  registry?: Registry;
  /** M3.5: the connector over the author's own linked installation, or null. Omitted = no private references. */
  privateGithub?: (authorId: string) => Promise<Connector | null>;
  now?: () => Date;
  newToken?: () => string;
  /** Test seam: awaited inside the transaction right after the post row lock is taken. */
  afterLock?: () => Promise<void>;
}

interface AttachInput {
  postId: string;
  authorId: string;
  url: string;
}

/** Each byte maps to a symbol with `b & 31`: 256 is a multiple of 32, so every symbol is equally likely (no bias). */
export function encodeBase32(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => BASE32.charAt(b & 31)).join("");
}

/** 12 characters of unpadded base32 from a CSPRNG, never derived from the URL (spec 2). `fill` fills the buffer in place and is injectable for tests; never a non-cryptographic generator. */
export function newRefToken(fill: (bytes: Uint8Array<ArrayBuffer>) => void = (bytes) => void crypto.getRandomValues(bytes)): string {
  const bytes = new Uint8Array(TOKEN_LENGTH);
  fill(bytes);
  return encodeBase32(bytes);
}

const fail = (reason: AttachFailure): AttachResult => ({ ok: false, reason });

function reasonOf(e: unknown): AttachFailure {
  if (e instanceof OriginRateLimitedError) return "rate_limited";
  if (e instanceof ConnectorError) return e.code;
  return "internal";
}

/**
 * "ok" when the author owns the post and no moderator (or pending auto-hide) controls its visibility. A card changes what
 * readers see, so the same freeze as an edit applies (#58: the moderator must rule on the version that was reported);
 * `POST_NOT_UNDER_MODERATION_SQL` is the one definition of that (author-hide.ts) and expects the post aliased `t`.
 * Only the confirmed owner can get "under_moderation", so it leaks nothing a stranger could not see.
 */
async function postState(db: Client, postId: string, authorId: string, forUpdate = false): Promise<"ok" | "not_found" | "under_moderation"> {
  const { rows } = await db.query<{ free: boolean }>(
    `SELECT (${POST_NOT_UNDER_MODERATION_SQL}) IS TRUE AS free FROM posts t WHERE t.id = $1 AND t.author_id = $2${forUpdate ? " FOR UPDATE OF t" : ""}`,
    [postId, authorId],
  );
  if (rows[0] === undefined) return "not_found";
  return rows[0].free ? "ok" : "under_moderation";
}

async function useCount(db: Client, postId: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM post_references WHERE post_id = $1", [postId]);
  return rows[0]?.n ?? 0;
}

/** The newest PUBLIC stored row for this key with a snapshot inside the freshness window. A private row is never reused across authors. */
async function findFresh(db: Client, kind: string, resourceKey: string, now: Date): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM "references"
      WHERE kind = $1 AND resource_key = $2 AND visibility = 'public' AND gone_at IS NULL AND snapshot IS NOT NULL AND updated_at > $3
      ORDER BY updated_at DESC LIMIT 1`,
    [kind, resourceKey, new Date(now.getTime() - FRESH_WINDOW_MS)],
  );
  return rows[0]?.id ?? null;
}

async function ownerScopedHash(ownerId: string, contentHash: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`private:${ownerId}:${contentHash}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Insert or refresh the shared row. A re-resolve of identical content lands on the same row (the UNIQUE), changed
 * content gets a new one. ⚠️ An existing snapshot is NEVER refilled: a takedown nulls it in place and that must stick.
 */
async function upsertReference(db: Client, kind: string, resolved: Resolved, ownerId: string | null): Promise<string> {
  // M3.5: a private row is frozen from birth, belongs to one author, and its hash is scoped to them so it can never land
  // on a public row or on another author's (PM ruling 2026-12-17: the global unique stays).
  const hash = ownerId === null ? resolved.contentHash : await ownerScopedHash(ownerId, resolved.contentHash);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO "references" (kind, resource_key, content_hash, snapshot, etag, last_modified, visibility, owner_user_id, frozen_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8::uuid, CASE WHEN $8::uuid IS NULL THEN NULL ELSE now() END)
     ON CONFLICT (kind, resource_key, content_hash)
     DO UPDATE SET updated_at = now(), etag = EXCLUDED.etag, last_modified = EXCLUDED.last_modified, revoked_at = NULL
     RETURNING id`,
    [
      kind,
      resolved.resourceKey,
      hash,
      JSON.stringify(resolved.snapshot),
      resolved.etag ?? null,
      resolved.lastModified ?? null,
      ownerId === null ? "public" : "private",
      ownerId,
    ],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("references upsert returned no row");
  return id;
}

/** Insert the use under a fresh token, retrying on a collision. Each attempt is a savepoint: a unique violation aborts the transaction. */
async function insertUse(db: Client, postId: string, referenceId: string, newToken: () => string): Promise<string> {
  for (let attempt = 0; attempt < TOKEN_ATTEMPTS; attempt += 1) {
    const token = newToken();
    await db.query("SAVEPOINT ref_token");
    try {
      await db.query(
        `INSERT INTO post_references (post_id, reference_id, token, position)
         VALUES ($1, $2, $3, (SELECT COALESCE(MAX(position), -1) + 1 FROM post_references WHERE post_id = $1))`,
        [postId, referenceId, token],
      );
      await db.query("RELEASE SAVEPOINT ref_token");
      return token;
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      await db.query("ROLLBACK TO SAVEPOINT ref_token");
    }
  }
  throw new Error("no unused token after several attempts");
}

async function rollback(db: Client): Promise<void> {
  try {
    await db.query("ROLLBACK");
  } catch (e) {
    console.error("references: rollback failed", e);
  }
}

/** The writes, in one transaction that holds the post row's lock. `referenceFor` runs inside it. */
async function store(
  db: Client,
  input: AttachInput,
  referenceFor: () => Promise<string>,
  reused: boolean,
  newToken: () => string,
  afterLock?: () => Promise<void>,
): Promise<AttachResult> {
  await db.query("BEGIN");
  try {
    const state = await postState(db, input.postId, input.authorId, true);
    if (state !== "ok") {
      await rollback(db);
      return fail(state === "not_found" ? "post_not_found" : "under_moderation");
    }
    if (afterLock !== undefined) await afterLock();
    if ((await useCount(db, input.postId)) >= MAX_REFERENCES_PER_POST) {
      await rollback(db);
      return fail("too_many_references");
    }
    const referenceId = await referenceFor();
    const token = await insertUse(db, input.postId, referenceId, newToken);
    await db.query("COMMIT");
    return { ok: true, token, referenceId, reused };
  } catch (e) {
    await rollback(db);
    throw e;
  }
}

/**
 * Public first. Only when GitHub says "not found" (which is also what a private repository looks like to the public
 * token) and the author has linked their own installation is it asked again with theirs.
 */
async function resolveFor(
  hit: { connector: Connector; id: Identified },
  authorId: string,
  deps: AttachDeps,
): Promise<{ resolved: Resolved; ownerId: string | null }> {
  try {
    return { resolved: await hit.connector.resolve(hit.id, deps.ctx), ownerId: null };
  } catch (e) {
    if (hit.id.kind !== "github" || !(e instanceof ConnectorError) || e.code !== "not_found") throw e;
    const own = (await deps.privateGithub?.(authorId)) ?? null;
    if (own === null) throw e;
    return { resolved: await own.resolve(hit.id, deps.ctx), ownerId: authorId };
  }
}

async function attach(db: Client, input: AttachInput, deps: AttachDeps): Promise<AttachResult> {
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    return fail("invalid_url");
  }
  const hit = (deps.registry ?? defaultRegistry).identify(url);
  if (hit === null) return fail("unsupported");
  const state = await postState(db, input.postId, input.authorId);
  if (state === "not_found") return fail("post_not_found");
  if (state === "under_moderation") return fail("under_moderation");
  // The per-user limiter is charged BEFORE the cache lookup, so a reuse of a stored row costs a unit too. Deliberate:
  // it keeps the check cheap and stops a user from probing which URLs are already stored.
  if (deps.limiter !== undefined) {
    const { success } = await deps.limiter.limit({ key: `refs-attach:${input.authorId}` });
    if (!success) return fail("rate_limited");
  }
  if ((await useCount(db, input.postId)) >= MAX_REFERENCES_PER_POST) return fail("too_many_references");

  const newToken = deps.newToken ?? newRefToken;
  const now = (deps.now ?? (() => new Date()))();
  const cached = await findFresh(db, hit.id.kind, hit.id.resourceKey, now);
  if (cached !== null) return store(db, input, () => Promise.resolve(cached), true, newToken, deps.afterLock);
  const { resolved, ownerId } = await resolveFor(hit, input.authorId, deps); // OUTSIDE the transaction
  return store(db, input, () => upsertReference(db, hit.id.kind, resolved, ownerId), false, newToken, deps.afterLock);
}

export async function attachReference(db: Client, input: AttachInput, deps: AttachDeps): Promise<AttachResult> {
  try {
    return await attach(db, input, deps);
  } catch (e) {
    const reason = reasonOf(e);
    if (reason === "internal") console.error("references: attach failed unexpectedly", e);
    return fail(reason);
  }
}
