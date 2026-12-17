// SPDX-License-Identifier: MIT OR Apache-2.0
import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { spend } from "../src/references/author-budget";
import { refreshReference, type RefreshBudget } from "../src/references/refresh";
import { createRegistry } from "../src/references/registry";

import type { Connector } from "../src/references/connector";
import type { FetchCtx, LiveResult } from "@thinkersjournal/shared";

/**
 * M3.5 Q3 kill-switch (PM, 2026-12-16): a PRIVATE reference whose look says `forbidden` or `gone` becomes snapshot-only:
 * `frozen_at` and `revoked_at` are stamped, the schedule is cleared, and the refresh sweep never looks again. A PUBLIC
 * reference answering `forbidden` keeps the old behaviour (live_state untouched, retry scheduled).
 */
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/thinkersjournal_test";

const NOW = new Date("2026-12-16T12:00:00.000Z");
const ctx: FetchCtx = { fetch: () => Promise.reject(new Error("the runner must not fetch itself")) };

let client: Client;
let postId: string;
const userIds: string[] = [];
const referenceIds: string[] = [];

async function seedPost(): Promise<string> {
  const uid = randomUUID();
  await client.query("INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'h')", [uid, `${uid}@refs-freeze.test`]);
  userIds.push(uid);
  await client.query("INSERT INTO profiles (user_id, username) VALUES ($1, $2)", [uid, `f${uid.replace(/-/g, "").slice(0, 20)}`]);
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO posts (author_id, slug, title, markdown_source, status, published_at)
     VALUES ($1, $2, 'A title', 'body', 'published', now()) RETURNING id`,
    [uid, `s-${randomUUID()}`],
  );
  return rows[0]!.id;
}

let seq = 0;
async function reference(visibility: "public" | "private", frozen = false): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO "references" (kind, resource_key, content_hash, visibility, snapshot, frozen_at, last_viewed_at)
     VALUES ('github', $1, $2, $3, '{"title":"T"}'::jsonb, $4, $5) RETURNING id`,
    [`github:o/${randomUUID()}`, randomUUID(), visibility, frozen ? NOW : null, NOW],
  );
  referenceIds.push(rows[0]!.id);
  const token = (seq++).toString(6).replace(/\d/g, (d) => "ABCDEF"[Number(d)]!).padStart(12, "2");
  await client.query("INSERT INTO post_references (post_id, reference_id, token) VALUES ($1, $2, $3)", [postId, rows[0]!.id, token]);
  return rows[0]!.id;
}

function connector(answer: LiveResult, calls: { n: number }): Connector {
  return {
    kind: "github",
    identify: () => null,
    resolve: () => Promise.reject(new Error("unused")),
    fetchLive() {
      calls.n += 1;
      return Promise.resolve(answer);
    },
    deepLink: (ref) => ref.canonicalUrl,
  };
}

const budget: RefreshBudget = {
  take: (_a, cost) => Promise.resolve(spend(null, NOW.getTime(), cost, { capacity: 60, refillPerMs: 60 / 3_600_000 })),
};

async function run(id: string, answer: LiveResult, calls = { n: 0 }) {
  return refreshReference(client, id, { registry: createRegistry([connector(answer, calls)]), ctx, budget, now: NOW });
}

async function read(id: string) {
  const { rows } = await client.query<{ frozen_at: Date | null; revoked_at: Date | null; next_check_at: Date | null; snapshot: unknown }>(
    `SELECT frozen_at, revoked_at, next_check_at, snapshot FROM "references" WHERE id = $1`,
    [id],
  );
  return rows[0]!;
}

beforeAll(async () => {
  client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  postId = await seedPost();
});

afterAll(async () => {
  await client.query("DELETE FROM posts WHERE author_id = ANY($1::uuid[])", [userIds]);
  await client.query(`DELETE FROM "references" WHERE id = ANY($1::uuid[])`, [referenceIds]);
  await client.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
  await client.end();
});

describe("private kill-switch", () => {
  it.each([
    ["forbidden", { access: "forbidden", diff: "unknown" } as LiveResult],
    ["gone", { access: "ok", diff: "gone" } as LiveResult],
  ])("%s on a private reference freezes it, stamps revoked_at, clears the schedule and keeps the snapshot", async (_n, answer) => {
    const id = await reference("private");
    expect(await run(id, answer)).toBe("frozen");
    const row = await read(id);
    expect(row.frozen_at?.toISOString()).toBe(NOW.toISOString());
    expect(row.revoked_at?.toISOString()).toBe(NOW.toISOString());
    expect(row.next_check_at).toBeNull();
    expect(row.snapshot).not.toBeNull();
  });

  it("a frozen private reference is never looked at again", async () => {
    const id = await reference("private", true);
    const calls = { n: 0 };
    expect(await run(id, { access: "ok", diff: "changed" }, calls)).toBe("frozen");
    expect(calls.n).toBe(0);
  });

  it("a public reference answering forbidden is NOT frozen (unchanged behaviour)", async () => {
    const id = await reference("public");
    expect(await run(id, { access: "forbidden", diff: "unknown" })).toBe("unknown");
    const row = await read(id);
    expect(row.frozen_at).toBeNull();
    expect(row.revoked_at).toBeNull();
  });
});
