// SPDX-License-Identifier: MIT OR Apache-2.0
import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PRIVATE_PURGE_MS, purgeRevokedPrivate } from "../src/references/private-purge";

/**
 * purgeRevokedPrivate (M3.5, PM ruling Q4-A 2026-12-16): captured content of a PRIVATE reference whose access was revoked
 * is deleted 30 days after `revoked_at`; the card shell (the row) stays so the card reads "access lost". Public rows and
 * rows not yet revoked are never touched. Every timestamp sits in the year 2000.
 */
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/thinkersjournal_test";

const NOW = new Date("2000-06-01T12:00:00.000Z");
const ago = (ms: number): Date => new Date(NOW.getTime() - ms);

let client: Client;
const ids: string[] = [];

async function seed(opts: { visibility: "public" | "private"; revokedAt: Date | null }): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO "references" (kind, resource_key, content_hash, visibility, revoked_at, snapshot, live_state)
     VALUES ('github', $1, $2, $3, $4, '{"title":"t"}'::jsonb, '{"access":"ok"}'::jsonb) RETURNING id`,
    [`github:o/${randomUUID()}`, randomUUID(), opts.visibility, opts.revokedAt],
  );
  ids.push(rows[0]!.id);
  return rows[0]!.id;
}

async function content(id: string): Promise<{ snapshot: unknown; live_state: unknown } | null> {
  const { rows } = await client.query(`SELECT snapshot, live_state FROM "references" WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

beforeAll(async () => {
  client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
});

afterAll(async () => {
  await client.query(`DELETE FROM "references" WHERE id = ANY($1::uuid[])`, [ids]);
  await client.end();
});

describe("purgeRevokedPrivate", () => {
  it("purges at day 30 and not at day 29, keeping the shell row", async () => {
    const at30 = await seed({ visibility: "private", revokedAt: ago(PRIVATE_PURGE_MS) });
    const at29 = await seed({ visibility: "private", revokedAt: ago(PRIVATE_PURGE_MS - 24 * 60 * 60 * 1000) });
    await purgeRevokedPrivate(client, NOW);
    expect(await content(at30)).toEqual({ snapshot: null, live_state: null });
    expect(await content(at29)).not.toEqual({ snapshot: null, live_state: null });
  });

  it("never touches a public row or an unrevoked private row", async () => {
    const pub = await seed({ visibility: "public", revokedAt: ago(PRIVATE_PURGE_MS * 3) });
    const live = await seed({ visibility: "private", revokedAt: null });
    await purgeRevokedPrivate(client, NOW);
    expect((await content(pub))?.snapshot).not.toBeNull();
    expect((await content(live))?.snapshot).not.toBeNull();
  });

  it("retires the hash with the content, but not the hash of a row a takedown had already emptied", async () => {
    const full = await seed({ visibility: "private", revokedAt: ago(PRIVATE_PURGE_MS) });
    const emptied = await seed({ visibility: "private", revokedAt: ago(PRIVATE_PURGE_MS) });
    await client.query(`UPDATE "references" SET snapshot = NULL, live_state = '{}'::jsonb WHERE id = $1`, [emptied]);
    await purgeRevokedPrivate(client, NOW);
    const { rows } = await client.query<{ id: string; retired: boolean }>(
      `SELECT id, content_hash = 'purged:' || id::text AS retired FROM "references" WHERE id = ANY($1::uuid[])`,
      [[full, emptied]],
    );
    expect(Object.fromEntries(rows.map((r) => [r.id, r.retired]))).toEqual({ [full]: true, [emptied]: false });
  });

  it("is idempotent and returns the number of rows purged", async () => {
    const id = await seed({ visibility: "private", revokedAt: ago(PRIVATE_PURGE_MS + 1000) });
    expect(await purgeRevokedPrivate(client, NOW)).toBeGreaterThanOrEqual(1);
    expect(await content(id)).toEqual({ snapshot: null, live_state: null });
    expect(await purgeRevokedPrivate(client, NOW)).toBe(0);
  });
});
