// SPDX-License-Identifier: MIT OR Apache-2.0
// M3.5: a private reference made from the author's own installation, and the stored side of the link.
import { randomInt, randomUUID } from "node:crypto";

import { ApiCredential, ConnectorError, contentHash, type FetchCtx, type Identified, type RepoSnapshot } from "@thinkersjournal/shared";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attachReference } from "../src/references/attach";
import {
  createLinkState,
  installationIdOf,
  revokeGithubLink,
  revokeRemovedRepositories,
  saveLink,
  takeLinkState,
} from "../src/references/github-link";
import { createRegistry } from "../src/references/registry";

import type { Connector } from "../src/references/connector";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/thinkersjournal_test";

let client: Client;
const userIds: string[] = [];
const keys: string[] = [];

async function newAuthor(): Promise<{ userId: string; postId: string }> {
  const uid = randomUUID();
  await client.query("INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'h')", [uid, `${uid}@refs-private.test`]);
  userIds.push(uid);
  await client.query("INSERT INTO profiles (user_id, username) VALUES ($1, $2)", [uid, `p${uid.replace(/-/g, "").slice(0, 20)}`]);
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO posts (author_id, slug, title, markdown_source) VALUES ($1, $2, 'A title', 'body') RETURNING id`,
    [uid, `s-${randomUUID()}`],
  );
  return { userId: uid, postId: rows[0]!.id };
}

const CTX: FetchCtx = { fetch: () => Promise.reject(new Error("no network here")) };
const SNAPSHOT: RepoSnapshot = { kind: "github", type: "issue", title: "Secret plan", state: "open", capturedAt: "2000-01-01T00:00:00.000Z" };

function connector(resolve: (id: Identified) => Promise<RepoSnapshot>): Connector<"github"> {
  return {
    kind: "github",
    identify: (url) => ({ kind: "github", canonicalUrl: url.href, resourceKey: `github:${url.pathname}` }),
    async resolve(id) {
      const snapshot = await resolve(id);
      return { resourceKey: id.resourceKey, snapshot, contentHash: await contentHash(snapshot) };
    },
    fetchLive: () => Promise.reject(new Error("unused")),
    deepLink: (ref) => ref.canonicalUrl,
  };
}

const notFound = connector(() => Promise.reject(new ConnectorError("not_found", "no", false)));
const found = connector(() => Promise.resolve(SNAPSHOT));
const url = (): string => {
  const u = `https://github.com/octo/${randomUUID()}`;
  keys.push(`github:${new URL(u).pathname}`);
  return u;
};

async function rowsFor(u: string) {
  const { rows } = await client.query<{ visibility: string; owner_user_id: string | null; frozen: boolean; content_hash: string }>(
    `SELECT visibility, owner_user_id, frozen_at IS NOT NULL AS frozen, content_hash FROM "references" WHERE resource_key = $1 ORDER BY created_at`,
    [`github:${new URL(u).pathname}`],
  );
  return rows;
}

const attach = (a: { userId: string; postId: string }, u: string, pub: Connector<"github">, own: Connector<"github"> | null) =>
  attachReference(client, { postId: a.postId, authorId: a.userId, url: u }, {
    ctx: CTX,
    registry: createRegistry([pub]),
    privateGithub: () => Promise.resolve(own),
  });

beforeAll(async () => {
  client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
});

afterAll(async () => {
  await client.query("DELETE FROM posts WHERE author_id = ANY($1::uuid[])", [userIds]);
  await client.query(`DELETE FROM "references" WHERE resource_key = ANY($1::text[])`, [keys]);
  await client.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
  await client.end();
});

describe("attach: a private GitHub resource", () => {
  it("is stored private, owned by the author, and frozen", async () => {
    const a = await newAuthor();
    const u = url();
    expect((await attach(a, u, notFound, found)).ok).toBe(true);
    expect(await rowsFor(u)).toMatchObject([{ visibility: "private", owner_user_id: a.userId, frozen: true }]);
  });

  it("two authors with the same private content get two rows, and neither shares the public one", async () => {
    const [a, b, c] = [await newAuthor(), await newAuthor(), await newAuthor()];
    const u = url();
    await attach(a, u, notFound, found);
    await attach(b, u, notFound, found);
    await attach(c, u, found, null);
    const rows = await rowsFor(u);
    expect(rows.map((r) => r.owner_user_id)).toEqual([a.userId, b.userId, null]);
    expect(new Set(rows.map((r) => r.content_hash)).size).toBe(3);
  });

  it("a fresh private row is never reused for another author", async () => {
    const [a, b] = [await newAuthor(), await newAuthor()];
    const u = url();
    await attach(a, u, notFound, found);
    expect(await attach(b, u, notFound, null)).toEqual({ ok: false, reason: "not_found" });
  });

  it("with no linked installation the answer is the public one's", async () => {
    const a = await newAuthor();
    expect(await attach(a, url(), notFound, null)).toEqual({ ok: false, reason: "not_found" });
  });
});

describe("the GitHub link", () => {
  const NOW = new Date("2000-01-01T00:00:00.000Z");

  it("a state works once, only for the account and session that started it, and only for ten minutes", async () => {
    const [a, b] = [await newAuthor(), await newAuthor()];
    const { state } = await createLinkState(client, a.userId, "session-a", NOW);
    expect(await takeLinkState(client, b.userId, "session-a", state, NOW)).toBeNull();
    expect(await takeLinkState(client, a.userId, "session-other", state, NOW)).toBeNull();
    expect(await takeLinkState(client, a.userId, "session-a", state, new Date(NOW.getTime() + 11 * 60_000))).toBeNull();
    expect(await takeLinkState(client, a.userId, "session-a", state, NOW)).not.toBeNull();
    expect(await takeLinkState(client, a.userId, "session-a", state, NOW)).toBeNull();
  });

  it("a repository taken out of the installation revokes its copies and no others; only a 404 does", async () => {
    const a = await newAuthor();
    const [gone, kept, down] = [url(), url(), url()];
    for (const u of [gone, kept, down]) await attach(a, u, notFound, found);
    const status = (u: string) => (u === gone ? 404 : u === down ? 503 : 200);
    const ctx: FetchCtx = {
      async fetch(asked) {
        const u = [gone, kept, down].find((x) => String(asked).endsWith(new URL(x).pathname))!;
        return { status: status(u), finalUrl: String(asked), contentType: "application/json", headers: {}, body: "{}", truncated: false };
      },
    };
    expect(await revokeRemovedRepositories(client, a.userId, ctx, new ApiCredential("Bearer", "t"), NOW)).toBe(1);
    const { rows } = await client.query<{ resource_key: string }>(
      `SELECT resource_key FROM "references" WHERE owner_user_id = $1 AND revoked_at IS NOT NULL`,
      [a.userId],
    );
    expect(rows).toEqual([{ resource_key: `github:${new URL(gone).pathname}` }]);
  });

  it("one installation belongs to one account; revoking stamps only that author's private rows", async () => {
    const [a, b] = [await newAuthor(), await newAuthor()];
    const installation = randomInt(1, 1e12);
    expect(await saveLink(client, a.userId, installation, 5)).toBe("linked");
    expect(await saveLink(client, a.userId, installation, 5)).toBe("linked");
    expect(await saveLink(client, b.userId, installation, 5)).toBe("taken");
    const u = url();
    await attach(a, u, notFound, found);
    await attach(b, u, notFound, found);
    await revokeGithubLink(client, a.userId, NOW);
    expect(await installationIdOf(client, a.userId)).toBeNull();
    const { rows } = await client.query<{ owner_user_id: string }>(
      `SELECT owner_user_id FROM "references" WHERE owner_user_id = ANY($1::uuid[]) AND revoked_at IS NOT NULL`,
      [[a.userId, b.userId]],
    );
    expect(rows).toEqual([{ owner_user_id: a.userId }]);
  });
});
