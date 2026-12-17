// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * POST /references/:id/publish (M3.5 Q2, CireSnave board 670): the author publishes the frozen copy of a private
 * reference, which makes private content public. `confirmed` must be exactly `true`; anything else answers 409
 * CONFIRMATION_REQUIRED with the words to show, and changes nothing. A reference that is not the caller's, or does not
 * exist, is the same 404 (no ownership oracle). The rules live in `publishPrivateReference`.
 */
import { PublishPrivateReferenceInput } from "@thinkersjournal/shared";

import { runMutatingPipeline } from "../auth/pipeline";
import { withClient } from "../db/client";
import { errorResponse } from "../http/errors";
import { PUBLISH_PRIVATE_CONFIRMATION, publishPrivateReference } from "../references/private-publish";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handlePublishPrivateReference(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  params: Readonly<Record<string, string>>,
): Promise<Response> {
  const result = await runMutatingPipeline(request, env, ctx, { requireVerifiedEmail: true });
  if (result instanceof Response) return result;
  const { userId } = result.session;

  const id = params.id;
  if (!UUID_RE.test(id)) return errorResponse("INVALID_INPUT", 400, { fields: ["id"] });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_JSON", 400);
  }
  const parsed = PublishPrivateReferenceInput.safeParse(body);
  if (!parsed.success) return errorResponse("INVALID_INPUT", 400, { fields: ["confirmed"] });

  const outcome = await withClient(env.HYPERDRIVE_FRESH, ctx, (db) =>
    publishPrivateReference(db, id, userId, parsed.data.confirmed, new Date()),
  );
  switch (outcome) {
    case "published":
      return new Response(JSON.stringify({ published: true }), { status: 200, headers: { "content-type": "application/json" } });
    case "needs_confirmation":
      return errorResponse("CONFIRMATION_REQUIRED", 409, { message: PUBLISH_PRIVATE_CONFIRMATION });
    case "not_publishable":
      return errorResponse("REFERENCE_NOT_PUBLISHABLE", 409, { message: "Only a frozen private reference with access intact can be published." });
    default:
      return errorResponse("NOT_FOUND", 404);
  }
}
