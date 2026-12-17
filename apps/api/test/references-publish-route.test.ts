// SPDX-License-Identifier: MIT OR Apache-2.0
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import worker from "../src";
import { withClient } from "../src/db/client";
import { createVerifiedActor, deleteCreatedUsers } from "./actor";

import type { Actor } from "./actor";

/**
 * POST /references/:id/publish (M3.5 Q2, board 670): publishing a frozen private copy needs the author's explicit
 * confirmation. Without `confirmed: true` the answer is 409 CONFIRMATION_REQUIRED carrying the words to show, and nothing
 * changes. Each case names the mutation that must turn it red.
 */
const ORIGIN = "http://localhost:8787";
let owner: Actor;
let other: Actor;
let refId: string;

async function call(actor: Actor | null, id: string, body: unknown): Promise<Response> {
  const ctx = createExecutionContext();
  const headers: Record<string, string> = { Origin: ORIGIN, "content-type": "application/json" };
  if (actor !== null) {
    headers.Cookie = actor.cookie;
    headers["X-CSRF-Token"] = actor.csrfToken;
  }
  const res = await worker.fetch(
    new Request(`https://api.test/references/${id}/publish`, { method: "POST", headers, body: JSON.stringify(body) }),
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}
const publishedAt = (id: string) =>
  withClient(env.HYPERDRIVE_FRESH, createExecutionContext(), async (db) => {
    const { rows } = await db.query<{ published_at: Date | null }>(`SELECT published_at FROM "references" WHERE id = $1`, [id]);
    return rows[0]!.published_at;
  });

beforeAll(async () => {
  owner = await createVerifiedActor();
  other = await createVerifiedActor();
  refId = await withClient(env.HYPERDRIVE_FRESH, createExecutionContext(), async (db) => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO "references" (kind, resource_key, content_hash, visibility, owner_user_id, snapshot, frozen_at)
       VALUES ('github', $1, $2, 'private', $3, '{"title":"T"}'::jsonb, now()) RETURNING id`,
      [`github:o/${crypto.randomUUID()}`, crypto.randomUUID(), owner.userId],
    );
    return rows[0]!.id;
  });
});
afterAll(async () => {
  await withClient(env.HYPERDRIVE_FRESH, createExecutionContext(), (db) => db.query(`DELETE FROM "references" WHERE id = $1`, [refId]));
  await deleteCreatedUsers();
});

describe("POST /references/:id/publish", () => {
  it("401 without a session (mutation: drop runMutatingPipeline)", async () => {
    expect((await call(null, refId, { confirmed: true })).status).toBe(401);
  });
  it("400 INVALID_INPUT when confirmed is missing or not a boolean (mutation: default confirmed to true)", async () => {
    for (const body of [{}, { confirmed: "yes" }]) {
      const res = await call(owner, refId, body);
      expect([res.status, ((await res.json()) as { code: string }).code]).toEqual([400, "INVALID_INPUT"]);
    }
  });
  it("409 CONFIRMATION_REQUIRED with the words, and nothing changes, when confirmed is false", async () => {
    const res = await call(owner, refId, { confirmed: false });
    const body = (await res.json()) as { code: string; message?: string };
    expect([res.status, body.code]).toEqual([409, "CONFIRMATION_REQUIRED"]);
    expect(body.message).toMatch(/private/i);
    expect(await publishedAt(refId)).toBeNull();
  });
  it("404 for another user (same answer as a missing reference; mutation: skip the owner check)", async () => {
    expect((await call(other, refId, { confirmed: true })).status).toBe(404);
    expect(await publishedAt(refId)).toBeNull();
  });
  it("200 and published_at set for the owner with confirmed true", async () => {
    expect((await call(owner, refId, { confirmed: true })).status).toBe(200);
    expect(await publishedAt(refId)).not.toBeNull();
  });
});
