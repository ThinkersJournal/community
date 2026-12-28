// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * THE API ERROR ENVELOPE — a WIRE CONTRACT shared by the `api` Worker (which
 * emits it) and the `web` Worker (which branches on it).
 *
 * ⚠️ EVERY non-2xx api response body is `{ code, message?, fields?, suggestions? }`
 * with `content-type: application/json`. Success bodies are per-route and are
 * NOT covered by this type — `POST /auth/logout` still answers 200 with an
 * empty body and `GET /health` still answers "ok".
 *
 * ⚠️ THE `code` STRINGS ARE THE CONTRACT, NOT THE `message`. `web` keys off
 * `code`; renaming one is a breaking change to both Workers at once. `message`
 * is optional, human-facing, and must NEVER be relied on programmatically —
 * and must never carry a submitted value (one of them is a password).
 *
 * This union is declared in ONE place for the same reason
 * apps/api/src/auth/encoding.ts exists: copies that must agree exactly are
 * copies that drift. Codes introduced by later M1 tasks are listed here from
 * the start so the union has a single home rather than five small edits.
 */
export type ApiErrorCode =
  // --- request shape -------------------------------------------------------
  | "INVALID_JSON"           // 400 — the body was not JSON at all
  | "INVALID_INPUT"          // 400 — zod rejected it; `fields` names the paths
  | "INVALID_TOKEN"          // 400 — a verification token is unknown/expired/used
  | "INVALID_RESET_TOKEN"    // 400 — a password-reset token is unknown/expired/used (#70)
  | "CANNOT_FOLLOW_SELF"     // 400 — a user cannot follow themselves (M2.1)
  | "INVALID_REACTION_KIND"  // 400 — kind not in the four-tone set (M2.2)
  | "CANNOT_BLOCK_SELF"      // 400 — a user cannot block themselves (M4)
  | "INVALID_REPORT_TARGET"  // 400 — zero or both of postId/commentId set (M4)
  // --- authentication ------------------------------------------------------
  | "UNAUTHORIZED"           // 401 — no usable session (pipeline)
  | "LOGIN_REQUIRED"         // 401 — this route needs a session to proceed
  | "INVALID_CREDENTIALS"    // 401 — login only; deliberately not enumerable
  // --- authorization -------------------------------------------------------
  | "ADMIN_REQUIRED"         // 401 — no valid Cloudflare Access identity (M4 2a)
  | "FORBIDDEN"              // 403 — origin/CSRF/Turnstile rejection
  // 403 — login only, and only with the api's LOGIN_CHALLENGE flag on: this
  // address or this host has made several attempts in the last minute, so THIS
  // attempt needs a solved Turnstile token (`turnstileToken`) before the password
  // is looked at. The one deliberately DISTINGUISHABLE answer on that route, safe
  // because it is a function of (the attempted address string, the client IP,
  // the soft counters) and never of whether an account exists. Also answers a
  // token that failed siteverify, so the page can simply re-render the widget.
  | "CHALLENGE_REQUIRED"
  // 403 — #50 Q2: the account is banned or currently suspended. Said ONLY to
  // someone who already proved they hold the account (a correct password at
  // login, or the account's own live session in the pipeline) — a wrong
  // password still gets INVALID_CREDENTIALS, so a stranger learns nothing.
  // The body carries `barred` (AccountBarredDetail).
  | "ACCOUNT_BARRED"
  // 409 — #113: a warn/suspend/ban on an account that is already permanently
  // disabled (banned, or terminated on the CSAM path). A second ban would be a
  // log row that changes nothing; a suspension or warning of a disabled account
  // would read as a step DOWN the ladder. "Disabled", not "banned": the code
  // must not tell a moderator a terminated account was merely banned.
  | "ACCOUNT_ALREADY_DISABLED"
  | "EMAIL_NOT_VERIFIED"     // 403 — the soft gate
  | "ALREADY_VERIFIED"       // 409 — resend-verification on a verified account (T10)
  | "QUOTA_EXCEEDED"         // 403 — per-user media quota (T8)
  | "BLOCKED"                // 403 — actor is blocked by the interaction's target (M4)
  // --- resources -----------------------------------------------------------
  | "NOT_FOUND"              // 404 — no such route, or no such visible resource
  | "EMAIL_TAKEN"            // 409 — a VERIFIED duplicate at signup
  | "SLUG_TAKEN"             // 409 — could not place a unique slug (T9)
  | "IDEMPOTENCY_KEY_REUSED" // 422 — POST /posts: this Idempotency-Key was used for a DIFFERENT request
  | "ALREADY_BLOCKED"        // 409 — reserved for future use; block is idempotent (M4)
  | "NOT_BLOCKED"            // 404 — unblock of a pair that is not blocked (M4)
  // USERNAME_TAKEN is now also signup's collision code (handle-at-signup Task
  // 3) — no longer M2.1-only. USERNAME_REQUIRED/USERNAME_ALREADY_SET, the old
  // post-signup "choose a handle" flow's codes, are RETIRED (handle-at-signup
  // Task 4): the handle is chosen once, at signup, with no separate step to
  // gate or re-choose.
  | "USERNAME_TAKEN"         // 409 — the requested handle is already in use
  | "COMMENT_NOT_FOUND"      // 404 — no such visible comment / parent (M2.2)
  | "COMMENT_DELETED"        // 409 — the target comment is tombstoned (M2.2)
  | "COMMENT_DEPTH_EXCEEDED" // 409 — reply would exceed the depth-8 cap (M2.2)
  // 409 — POST /admin/dsa-notices/:id/close (#113 final-review addendum,
  // 2026-10-01): the notice's target still exists (decide.ts is the path for
  // that), or the notice is already resolved. A nonexistent notice id is
  // NOT_FOUND, not this.
  | "DSA_NOTICE_NOT_ORPHANED"
  // 409 - POST /admin/dmca-notices/:id/takedown and /reject (R9): the notice is
  // unconfirmed or already decided (DMCA_NOT_PENDING), or the material is gone
  // so only a rejection is possible (DMCA_TARGET_GONE).
  | "DMCA_NOT_PENDING"
  | "DMCA_TARGET_GONE"
  // --- payloads ------------------------------------------------------------
  | "PAYLOAD_TOO_LARGE"      // 413 — over the streaming size cap (T8)
  | "UNSUPPORTED_MEDIA_TYPE" // 415 — failed the magic-byte allowlist (T7/T8)
  // --- limits --------------------------------------------------------------
  | "RATE_LIMITED"           // 429
  // --- availability --------------------------------------------------------
  // 503 — a required server-side secret is missing, so the request is refused
  // rather than served without a check it depends on (signup without
  // RESERVED_EMAIL_KEY, migration 0023). An operator problem, not the client's.
  | "SERVICE_UNAVAILABLE"
  // --- author self-hide (#61 follow-up) -------------------------------------
  // 403 — the post's visibility is controlled by moderation (an auto-hide
  // still pending review, or a moderator's keep_hidden/remove decision), not
  // by the author. Covers BOTH directions: the author cannot unhide it
  // themselves, AND the author cannot layer their own hide on top of it
  // either (that would silently vanish the moment a moderator restores the
  // post, with no record it was ever asked for). Confirmed ownership by the
  // time this is returned, so — unlike the general "zero rows -> 404, never
  // 403" rule, which guards against confirming a STRANGER's guess — telling
  // the confirmed owner they don't control this post's visibility leaks
  // nothing new.
  // #58: also refuses an EDIT (PATCH /posts/:id) under the same condition —
  // the moderator must rule on the version that was reported.
  | "POST_UNDER_MODERATION"
  // 403 — #58: PATCH /comments/:id on the caller's own HIDDEN comment. A
  // comment's hidden_at is only ever moderation's (no author self-hide for
  // comments). Same confirmed-owner reasoning as POST_UNDER_MODERATION.
  | "COMMENT_UNDER_MODERATION"
  // 409 — account-legal-hold spec §3 T3: POST
  // /admin/accounts/:handle/holds/:id/release on a hold that cannot be
  // released in the app — either its category is `csam` (never released by
  // app code; the DB's own CHECK backs this up) or it is already released.
  // A nonexistent id, or a hold of a different user than `:handle`, is
  // NOT_FOUND, not this. The `same_admin` refusal is a separate, distinct
  // FORBIDDEN (it is about WHO is asking, not whether the hold itself can
  // ever be released).
  | "HOLD_NOT_RELEASABLE"
  // 409 — #113 plan B appeals. APPEAL_EXISTS: this action already has an
  // appeal (one per action). APPEAL_WINDOW_CLOSED: the action is older than
  // APPEAL_WINDOW_DAYS. NOT_APPEALABLE: the action is not in
  // APPEALABLE_ACTIONS (user_terminate, #114), or a ban's grant would lift a
  // later termination. APPEAL_RESOLVED: a moderator resolving an appeal that
  // is already resolved. APPEAL_SUPERSEDED: granting a content appeal whose
  // action a NEWER content decision on the same post/comment has replaced (a
  // stale grant must not override it; denying it stays allowed).
  | "APPEAL_EXISTS"
  | "APPEAL_WINDOW_CLOSED"
  | "NOT_APPEALABLE"
  | "APPEAL_RESOLVED"
  | "APPEAL_SUPERSEDED"
  // 409 — POST /admin/notices/:id/resend: the notice has no live account to
  // send to (a reporter row, or an anonymised or vanished recipient).
  | "NOT_RESENDABLE"
  // 422 — POST /posts/:id/references (M3.4): the URL could not become a card. The body carries `reason`
  // (an attach failure); the author's URL simply stays an ordinary link, so this never loses the post.
  | "REFERENCE_FAILED"
  // 409 — POST /references/:id/publish (M3.5): publishing a private reference needs `confirmed: true`; the body
  // carries the words to show. REFERENCE_NOT_PUBLISHABLE: not frozen, revoked, or not private.
  | "CONFIRMATION_REQUIRED"
  | "REFERENCE_NOT_PUBLISHABLE"
  // 422 — POST /connections/github/complete (M3.5): the link was not made. The body carries `reason`.
  | "GITHUB_LINK_FAILED";

export interface ApiErrorBody {
  code: ApiErrorCode;
  /** For REFERENCE_FAILED: why the card could not be made. Branch on this, never on `message`. */
  reason?: string;
  /** Human-facing only. Never branch on it; never put a submitted value in it. */
  message?: string;
  /** For INVALID_INPUT: the offending FIELD NAMES only — never their values. */
  fields?: string[];
  /** For USERNAME_TAKEN: a few available handle suggestions. Advisory; never branch on it. */
  suggestions?: string[];
  /** For ACCOUNT_BARRED: which bar applies, and (for a suspension) when it ends. */
  barred?: AccountBarredDetail;
}

/**
 * #50 Q2 — what a barred user is told. `until` is the suspension's end as an
 * ISO-8601 string. A ban has no end. `reason` is the moderator's statement of
 * reasons from the newest suspend or ban action against this account (#113)
 * — NEVER sent for a `terminate` (the CSAM path): whether to state that one's
 * reason to the account holder is an open legal question (#114).
 */
export type AccountBarredDetail =
  | { readonly kind: "banned"; readonly reason?: string }
  | { readonly kind: "suspended"; readonly until: string; readonly reason?: string };

/** Narrow an unknown parsed body to the envelope. Structural, not exhaustive. */
export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { code?: unknown }).code === "string"
  );
}
