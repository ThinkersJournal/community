// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * M3.5 Q2 (CireSnave, board 670, verbatim: "we should ask for confirmation from the user when they publish since they are
 * making something private public"): publishing a frozen copy of a private reference is the author's explicit act, and it
 * is confirmed first, in words that say private content is becoming public.
 *
 * `confirmed` must be exactly `true`: a request without it changes nothing and exposes nothing. Only the owner can publish,
 * and only a FROZEN reference that has not lost access (not revoked), so what becomes public is the frozen snapshot and
 * never a live view.
 */
import type { Client } from "pg";

/** The words the confirmation step shows; the client must display this text before it sends `confirmed: true`. */
export const PUBLISH_PRIVATE_CONFIRMATION =
  "This resource is private. Publishing makes a frozen copy of it public: anyone who can read your post will see it. Publish it?";

export type PublishOutcome = "published" | "needs_confirmation" | "forbidden" | "not_publishable" | "missing";

export async function publishPrivateReference(
  db: Client,
  referenceId: string,
  userId: string,
  confirmed: boolean,
  now: Date,
): Promise<PublishOutcome> {
  if (!confirmed) return "needs_confirmation";
  const { rows } = await db.query<{ owner_user_id: string | null; frozen_at: Date | null; revoked_at: Date | null; visibility: string }>(
    `SELECT owner_user_id, frozen_at, revoked_at, visibility FROM "references" WHERE id = $1`,
    [referenceId],
  );
  const row = rows[0];
  if (row === undefined) return "missing";
  if (row.owner_user_id === null || row.owner_user_id !== userId) return "forbidden";
  if (row.visibility !== "private" || row.frozen_at === null || row.revoked_at !== null) return "not_publishable";
  await db.query(
    `UPDATE "references" SET published_at = COALESCE(published_at, $2), updated_at = $2
      WHERE id = $1 AND owner_user_id = $3 AND frozen_at IS NOT NULL AND revoked_at IS NULL`,
    [referenceId, now, userId],
  );
  return "published";
}
