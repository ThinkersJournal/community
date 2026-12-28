// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * M3.5: purge the captured content of PRIVATE references whose access was revoked (PM ruling Q4-A, 2026-12-16).
 *
 * Thirty days after `revoked_at` the row's `snapshot` and `live_state` are nulled; the row stays as the card shell, which
 * renders "access lost". Public rows and rows never revoked are never touched. `moderation_snapshots` is a different table
 * and keeps the moderation retention and the one-year floor: this pass does not read or write it.
 *
 * Idempotent: a row already purged matches nothing. `FOR UPDATE SKIP LOCKED` so two sweeps never fight over a row.
 */
import type { Client } from "pg";

/** Captured private content is deleted this long after access was revoked: 30 days. */
export const PRIVATE_PURGE_MS = 30 * 24 * 60 * 60 * 1000;
/** One run's cap; a backlog is finished over later runs. */
export const PRIVATE_PURGE_BATCH = 500;

/** Null the content of up to `limit` revoked private references at least PRIVATE_PURGE_MS past `revoked_at`. Returns the count. */
export async function purgeRevokedPrivate(db: Client, now: Date, limit: number = PRIVATE_PURGE_BATCH): Promise<number> {
  const { rowCount } = await db.query(
    // The hash is retired with the content, so attaching the same thing again makes a new row instead of reviving an
    // empty one. A row already emptied by a takedown keeps its hash, so it can never be refilled.
    `UPDATE "references" SET snapshot = NULL, live_state = NULL, updated_at = $1,
            content_hash = CASE WHEN snapshot IS NULL THEN content_hash ELSE 'purged:' || id::text END
      WHERE id IN (
        SELECT r.id FROM "references" r
         WHERE r.visibility = 'private'
           AND r.revoked_at IS NOT NULL
           AND r.revoked_at <= $2
           AND (r.snapshot IS NOT NULL OR r.live_state IS NOT NULL)
         ORDER BY r.revoked_at, r.id
         LIMIT $3
         FOR UPDATE OF r SKIP LOCKED)`,
    [now, new Date(now.getTime() - PRIVATE_PURGE_MS), limit],
  );
  return rowCount ?? 0;
}
