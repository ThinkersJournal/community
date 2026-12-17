// SPDX-License-Identifier: MIT OR Apache-2.0
import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { loadRefCards } from "../src/references/load-cards";
import { PUBLISH_PRIVATE_CONFIRMATION, publishPrivateReference } from "../src/references/private-publish";

/**
 * M3.5 Q2 (CireSnave, board 670): a non-owner sees a private card's TITLE AND SOURCE ONLY until the author publishes the
 * frozen copy, and publishing first needs an explicit confirmation that says private content is becoming public.
 * A publish request without the confirmation does nothing.
 */
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/thinkersjournal_test";

let client: Client;
let ownerId: string;
let strangerId: string;
let postId: string;
const userIds: string[] = [];
const referenceIds: string[] = [];
const SNAP = { title: "Secret repo", description: "private words", siteName: "GitHub", image: { storage: "remote", url: "https://example.com/i.png" } };

async function newUser(): Promise<string> {
  const uid = randomUUID();
  await client.query("INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'h')", [uid, `${uid}@refs-priv.test`]);
  userIds.push(uid);
  await client.query("INSERT INTO profiles (user_id, username) VALUES ($1, $2)", [uid, `p${uid.replace(/-/g, "").slice(0, 20)}`]);
  return uid;
}

async function privateRef(token: string, extra: { frozen?: boolean; revoked?: boolean } = {}): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO "references" (kind, resource_key, content_hash, visibility, owner_user_id, snapshot, frozen_at, revoked_at)
     VALUES ('github', $1, $2, 'private', $3, $4::jsonb, $5, $6) RETURNING id`,
    [`github:o/${randomUUID()}`, randomUUID(), ownerId, JSON.stringify(SNAP), extra.frozen ? new Date() : null, extra.revoked ? new Date() : null],
  );
  referenceIds.push(rows[0]!.id);
  await client.query("INSERT INTO post_references (post_id, reference_id, token) VALUES ($1, $2, $3)", [postId, rows[0]!.id, token]);
  return rows[0]!.id;
}

async function publishedAt(id: string): Promise<Date | null> {
  const { rows } = await client.query<{ published_at: Date | null }>(`SELECT published_at FROM "references" WHERE id = $1`, [id]);
  return rows[0]!.published_at;
}

beforeAll(async () => {
  client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  ownerId = await newUser();
  strangerId = await newUser();
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO posts (author_id, slug, title, markdown_source, status, published_at)
     VALUES ($1, $2, 'A title', 'body', 'published', now()) RETURNING id`,
    [ownerId, `s-${randomUUID()}`],
  );
  postId = rows[0]!.id;
});

afterAll(async () => {
  await client.query("DELETE FROM posts WHERE author_id = ANY($1::uuid[])", [userIds]);
  await client.query(`DELETE FROM "references" WHERE id = ANY($1::uuid[])`, [referenceIds]);
  await client.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
  await client.end();
});

describe("non-owner render of a private reference", () => {
  it("shows title and source only to an anonymous viewer and to another user", async () => {
    await privateRef("AAAAAAAAAAAA");
    const expected = { kind: "github", deepLink: expect.any(String), title: "Secret repo" };
    expect((await loadRefCards(client, [postId])).get("AAAAAAAAAAAA")).toEqual(expected);
    expect((await loadRefCards(client, [postId], undefined, strangerId)).get("AAAAAAAAAAAA")).toEqual(expected);
  });

  it("shows the owner the full card", async () => {
    const card = (await loadRefCards(client, [postId], undefined, ownerId)).get("AAAAAAAAAAAA");
    expect(card).toMatchObject({ title: "Secret repo", description: "private words", siteName: "GitHub" });
  });
});

describe("publishPrivateReference", () => {
  it("does nothing without the confirmation", async () => {
    const id = await privateRef("BBBBBBBBBBBB");
    expect(await publishPrivateReference(client, id, ownerId, false, new Date())).toBe("needs_confirmation");
    expect(await publishedAt(id)).toBeNull();
    const anon = (await loadRefCards(client, [postId])).get("BBBBBBBBBBBB");
    expect(anon).not.toHaveProperty("description");
  });

  it("publishes with the confirmation, and then any viewer sees the frozen card", async () => {
    const id = await privateRef("CCCCCCCCCCCC", { frozen: true });
    expect(await publishPrivateReference(client, id, ownerId, true, new Date())).toBe("published");
    expect(await publishedAt(id)).not.toBeNull();
    expect((await loadRefCards(client, [postId])).get("CCCCCCCCCCCC")).toMatchObject({ description: "private words" });
  });

  it("refuses a user who is not the owner, even with the confirmation", async () => {
    const id = await privateRef("DDDDDDDDDDDD", { frozen: true });
    expect(await publishPrivateReference(client, id, strangerId, true, new Date())).toBe("forbidden");
    expect(await publishedAt(id)).toBeNull();
  });

  it("refuses a revoked reference and a live (not frozen) one", async () => {
    const revoked = await privateRef("EEEEEEEEEEEE", { revoked: true, frozen: true });
    const live = await privateRef("FFFFFFFFFFFF");
    expect(await publishPrivateReference(client, revoked, ownerId, true, new Date())).toBe("not_publishable");
    expect(await publishPrivateReference(client, live, ownerId, true, new Date())).toBe("not_publishable");
  });

  it("exports the confirmation words, which say private content is becoming public", () => {
    expect(PUBLISH_PRIVATE_CONFIRMATION).toMatch(/private/i);
    expect(PUBLISH_PRIVATE_CONFIRMATION).toMatch(/public/i);
  });
});
