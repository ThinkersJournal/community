// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * M3.2c-3c: the thin glue between the refresh engine and the Worker. The pure parts (`budgetFromEnv`, `enqueueDue`) are
 * unit-tested with fakes; the two Env-bound entry points (`sweepDueReferences` on the cron tick, `handleRefreshQueue` as the
 * Queue consumer) only assemble them.
 *
 * The sweep is behind `REFERENCE_REFRESH` ("1" = on, anything else off, shipped "0"): the queue and the consumer can exist
 * while nothing is sent. A claimed id whose message never reaches the queue is simply retried when its lease ends
 * (refresh-queue.ts), so a failed send is logged, never fatal.
 */
import { gcOrphanReferences } from "./gc";
import { productionFetchCtx } from "./guarded-fetch";
import { revokeUninstalled } from "./github-link";
import { purgeRevokedPrivate } from "./private-purge";
import { claimDueRefreshes, type RefreshMessage } from "./refresh-queue";
import { consumeRefreshBatch } from "./refresh-consumer";
import { refreshReference, type RefreshBudget } from "./refresh";
import { registryFromEnv } from "./registry";
import { withClient } from "../db/client";

/** The per-author budget, backed by the author's own Durable Object (one bucket per author id). */
export function budgetFromEnv(env: Pick<Env, "AUTHOR_BUDGET">): RefreshBudget {
  return { take: (authorId, cost) => env.AUTHOR_BUDGET.getByName(authorId).take(cost) };
}

export interface BatchSender {
  sendBatch(messages: { body: RefreshMessage }[]): Promise<unknown>;
}

/** Claim what is due and send one message per id. Returns how many were sent; a failed send throws. */
export async function enqueueDue(claim: () => Promise<string[]>, queue: BatchSender): Promise<number> {
  const ids = await claim();
  if (ids.length === 0) return 0;
  await queue.sendBatch(ids.map((referenceId) => ({ body: { referenceId } })));
  return ids.length;
}

/** The cron tick. Never throws (it runs under `waitUntil`). */
export async function sweepDueReferences(env: Env, ctx: ExecutionContext): Promise<void> {
  if (env.REFERENCE_REFRESH !== "1") return;
  try {
    await withClient(env.HYPERDRIVE_FRESH, ctx, (db) => enqueueDue(() => claimDueRefreshes(db, new Date()), env.REFRESH_QUEUE));
  } catch (err) {
    console.error("references: refresh sweep failed", err);
  }
}

/**
 * The daily pass. The orphan sweep (M3.2d) is behind the refresh flag; revoking and purging private content (M3.5) is a
 * promise to the author and runs whatever the flag says. Never throws (it runs under `waitUntil`).
 */
export async function gcReferencesDaily(env: Env, ctx: ExecutionContext): Promise<void> {
  try {
    const { n, purged } = await withClient(env.HYPERDRIVE_FRESH, ctx, async (db) => {
      const now = new Date();
      await revokeUninstalled(db, env, productionFetchCtx(), now);
      const purged = await purgeRevokedPrivate(db, now);
      return { n: env.REFERENCE_REFRESH === "1" ? await gcOrphanReferences(db, now) : 0, purged };
    });
    if (n > 0) console.log(`references: gc removed ${n} orphan(s)`);
    if (purged > 0) console.log(`references: purged ${purged} revoked private reference(s)`);
  } catch (err) {
    console.error("references: gc sweep failed", err);
  }
}

/** The Queue consumer: one database connection per batch, one refresh per distinct reference id. */
export async function handleRefreshQueue(batch: MessageBatch<unknown>, env: Env, ctx: ExecutionContext): Promise<void> {
  const fetchCtx = productionFetchCtx();
  const budget = budgetFromEnv(env);
  await withClient(env.HYPERDRIVE_FRESH, ctx, (db) =>
    consumeRefreshBatch(batch.messages, (id) => refreshReference(db, id, { registry: registryFromEnv(env), ctx: fetchCtx, budget, now: new Date(), notify: { env, ctx } })),
  );
}
