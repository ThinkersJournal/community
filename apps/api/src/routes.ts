// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * THE ROUTE TABLE — the single inventory of everything this Worker answers.
 *
 * ⚠️ EVERY ROUTE GOES HERE, and test/route-protection.test.ts IMPORTS this
 * array. A new mutating route is therefore held to default-deny (no Origin ->
 * 403, no session -> 401) from the moment it is added, whether or not anyone
 * thought about that file. If it runs `runMutatingPipeline`, it passes. If it
 * does not, it fails there — and the only way to make it pass without the
 * pipeline is to add it to PIPELINE_EXEMPT, which is a reviewable security
 * decision with a documented justification, not an omission.
 *
 * ⚠️ test/error-envelope.test.ts ALSO imports this array, for the same reason:
 * every route here must either produce a `{code, message?}` error under a
 * generic probe or be explicitly allowlisted as having no error path. Adding a
 * route without touching either file is safe; adding one that hand-rolls
 * `new Response("nope", { status: 400 })` is not.
 */
import { notFoundResponse } from "./http/errors";
import {
  handleAccountStatus,
  handleCancelDeletion,
  handleRequestDeletion,
} from "./routes/account";
import { handleTestRoute } from "./routes/__test";
import {
  handleAdminDecision,
  handleAdminQueue,
  handleAdminWhoami,
  handleApproveMediaAccess,
  handleBackfillHiddenMedia,
  handleCloseOrphanedDsaNotice,
  handleListDsaNotices,
  handleListMediaAccessRequests,
  handleRequestMediaAccess,
} from "./routes/admin";
import {
  handleAdminAccountAction,
  handleAdminTerminateAccount,
  handleAdminGetAccount,
  handleAdminImposeAccountHold,
  handleAdminReleaseAccountHold,
} from "./routes/admin-accounts";
import { handleAdminListAppeals, handleAdminResolveAppeal } from "./routes/admin-appeals";
import { handleAdminListUndeliveredNotices, handleAdminResendNotice } from "./routes/admin-notices";
import { handleAdminSecurityHeld, handleAdminSecurityRef } from "./routes/admin-security";
import {
  handleAppealByToken,
  handleAppealForPost,
  handleAppealSignedIn,
  handlePeekAppealToken,
} from "./routes/appeals";
import { handleAttachReference } from "./routes/post-references";
import {
  handleGithubConnection,
  handleGithubDisconnect,
  handleGithubLinkComplete,
  handleGithubLinkStart,
} from "./routes/github-connection";
import { handlePublishPrivateReference } from "./routes/reference-publish";
import { handleBlock, handleBlockStatus, handleListBlocks, handleUnblock } from "./routes/blocks";
import { handleCreateComment, handleDeleteComment, handleUpdateComment } from "./routes/comments";
import { handlePublicComments } from "./routes/comments-public";
import { handleCsrf } from "./routes/csrf";
import {
  handleDeleteRequest,
  handleDeleteRequestResend,
  handlePeekDeleteRequestToken,
} from "./routes/delete-request";
import { handleConfirmDsaNotice, handleDsaNotice, handlePeekDsaToken } from "./routes/dsa-notice";
import { handleConfirmDmcaNotice, handleDmcaNotice, handlePeekDmcaToken } from "./routes/dmca-notice";
import { handleDmcaClaimantSued, handleDmcaReject, handleDmcaTakedown, handleDmcaWithdraw, handleListDmcaNotices } from "./routes/admin-dmca";
import { handleFileDmcaCounter, handlePeekDmcaCounter } from "./routes/dmca-counter";
import { handleFeed } from "./routes/feed";
import { handleFollow, handleFollowStatus, handleUnfollow } from "./routes/follows";
import { handleForgotPassword } from "./routes/forgot-password";
import { handleHealthBuild } from "./routes/health-build";
import { handleHealthDb } from "./routes/health-db";
import { handleHealthSchema } from "./routes/health-schema";
import { handleHealthSecurityLedger } from "./routes/health-security-ledger";
import { handleLogin } from "./routes/login";
import { handleLogout, handleLogoutAll } from "./routes/logout";
import { handleUploadMedia } from "./routes/media";
import { handleGetRestrictedMedia } from "./routes/media-restricted";
import { handleMarkSeen } from "./notifications/seen";
import {
  handleListNotifications,
  handleMarkRead,
  handleUnreadCount,
} from "./routes/notifications";
import { handleNotificationsWs } from "./routes/notifications-ws";
import { handleGetNotificationPrefs, handlePutNotificationPrefs } from "./routes/notification-prefs";
import {
  handleCreatePost,
  handleDeletePost,
  handleGetPost,
  handleHidePost,
  handleUnhidePost,
  handleUpdatePost,
} from "./routes/posts";
import { handlerPostsLive } from "./routes/posts-live";
import { handleGetPostBySlug, handleListMyPosts } from "./routes/posts-mine";
import {
  handlePublicDiscover,
  handlePublicPost,
  handlePublicProfile,
  handlePublicRecent,
  handlePublicTag,
  handlePublicTags,
} from "./routes/public";
import {
  handleAddReaction,
  handleMyReactions,
  handlePublicReactions,
  handleRemoveReaction,
} from "./routes/reactions";
import { handleCreateReport } from "./routes/reports";
import { handleResendVerification } from "./routes/resend-verification";
import { handleResetPassword } from "./routes/reset-password";
import { handlePublicSearch } from "./routes/search";
import { handleSignup } from "./routes/signup";
import {
  handlePublicAuthors,
  handlePublicFollowers,
  handlePublicFollowing,
  handlePublicSocial,
} from "./routes/social-public";
import { handleUnsub } from "./routes/unsub";
import { handleGetMe } from "./routes/username";
import { handleAcceptTerms, handleTermsStatus } from "./routes/terms";
import { handleVerifyEmail } from "./routes/verify-email";

import type { RouteDef } from "./routing";

export const ROUTES: readonly RouteDef[] = [
  { method: "GET", pattern: "/health", handler: async () => new Response("ok", { status: 200 }) },

  // DB-reachability probe readout (db-health-probe). Distinct literal path
  // from `/health` above — no shadow risk. Reads only KV (never the DB); see
  // src/routes/health-db.ts and src/health/probe.ts.
  { method: "GET", pattern: "/health/db", handler: handleHealthDb },

  // Build identity (2026-09-24) — distinct literal path from both routes
  // above, no shadow risk. Pure runtime binding readout (version_metadata);
  // see src/routes/health-build.ts for why it has no `sha` field.
  { method: "GET", pattern: "/health/build", handler: handleHealthBuild },

  // The deploy-time migration gate's data source (#116, shape A) — distinct
  // literal path from the two routes above, no shadow risk. Discloses only a
  // boolean for a caller-supplied `?migration=` name, never a list or the
  // latest name (PM ruling); reads `pgmigrations` through HYPERDRIVE_FRESH.
  // See src/routes/health-schema.ts and scripts/check-migrations-applied.mjs.
  { method: "GET", pattern: "/health/schema", handler: handleHealthSchema },

  // Security ledger liveness (security-alerting spec §2.6 R2): one KV read, ok/stale,
  // no Durable Object call. See src/routes/health-security-ledger.ts.
  { method: "GET", pattern: "/health/security-ledger", handler: handleHealthSecurityLedger },

  // ⚠️ Signup and login do NOT run the mutating pipeline (src/auth/pipeline.ts)
  // — they are how a session comes to exist, so its "401 if no session" step
  // would reject every one of them. Each performs its own `checkOrigin` + rate
  // limiting inline. See the pipeline's header and PIPELINE_EXEMPT in
  // test/route-protection.test.ts.
  { method: "POST", pattern: "/auth/signup", handler: handleSignup },
  { method: "POST", pattern: "/auth/login", handler: handleLogin },

  // #70 — password reset. Same PIPELINE_EXEMPT shape as signup/login (no
  // session exists yet), each running its own inline `checkOrigin`. See
  // src/routes/forgot-password.ts and src/routes/reset-password.ts for the
  // full reasoning, including why their `checkOrigin` runs BEFORE parsing —
  // the one deliberate ordering difference from signup/login.
  { method: "POST", pattern: "/auth/forgot-password", handler: handleForgotPassword },
  { method: "POST", pattern: "/auth/reset-password", handler: handleResetPassword },

  // DSA Art. 16 notice-and-action intake (spec §8, decision #6, part of
  // #113). Same PIPELINE_EXEMPT shape as forgot-password/reset-password
  // above — no session exists for an anonymous reporter — running its own
  // inline `checkOrigin` + `DSA_LIMITER` + Turnstile. See
  // src/routes/dsa-notice.ts.
  { method: "POST", pattern: "/dsa-notice", handler: handleDsaNotice },

  // Confirmation half of the same flow (Task 3) — GET peeks (safe to retry,
  // never mutates), POST redeems. Same PIPELINE_EXEMPT shape as the intake
  // route above; see src/routes/dsa-notice.ts.
  { method: "GET", pattern: "/dsa-notice/confirm", handler: handlePeekDsaToken },
  { method: "POST", pattern: "/dsa-notice/confirm", handler: handleConfirmDsaNotice },

  // DMCA takedown notice intake (ROADMAP R9): the same unauthenticated shape as
  // the DSA pair above, in src/routes/dmca-notice.ts.
  { method: "POST", pattern: "/dmca-notice", handler: handleDmcaNotice },
  { method: "GET", pattern: "/dmca-notice/confirm", handler: handlePeekDmcaToken },
  { method: "POST", pattern: "/dmca-notice/confirm", handler: handleConfirmDmcaNotice },

  // The author's DMCA counter-notice (R9): the single-use token in the takedown email
  // is the credential, so no session; origin check and a per-IP limit inline.
  { method: "GET", pattern: "/dmca-counter", handler: handlePeekDmcaCounter },
  { method: "POST", pattern: "/dmca-counter", handler: handleFileDmcaCounter },

  // Unlike signup/login these DO run the pipeline — they have a session — but
  // WITHOUT `requireVerifiedEmail`: an unverified user must still be able to
  // end their own session. See src/routes/logout.ts.
  { method: "POST", pattern: "/auth/logout", handler: handleLogout },
  { method: "POST", pattern: "/auth/logout-all", handler: handleLogoutAll },

  // Same story as logout: a session, but deliberately WITHOUT
  // `requireVerifiedEmail` — this route exists FOR the unverified, so gating it
  // on verification would be a catch-22. See src/routes/resend-verification.ts.
  { method: "POST", pattern: "/auth/resend-verification", handler: handleResendVerification },

  // Delivers the CSRF token for the caller's session to the `web` Worker. NOT
  // the pipeline (and it must not be): the pipeline's CSRF step would require
  // the very token this route issues. See src/routes/csrf.ts.
  { method: "GET", pattern: "/auth/csrf", handler: handleCsrf },

  // Likewise NOT the pipeline: a GET carries no session/CSRF/epoch requirement.
  // This route authenticates INLINE (session + token ownership + epoch) for its
  // own reasons — see its header; do not weaken it.
  { method: "GET", pattern: "/verify-email", handler: handleVerifyEmail },

  // One-click unsubscribe (M2.3c). Token-authed, NOT the mutating pipeline — no
  // session/CSRF (a mail provider's cross-origin one-click). PIPELINE_EXEMPT.
  { method: "POST", pattern: "/unsub", handler: handleUnsub },

  // AUTHOR-facing content routes (src/routes/posts.ts). Each runs the mutating
  // pipeline inside its own handler, so the route owns its opt-ins — all three
  // are content mutation and therefore take `requireVerifiedEmail`. `GET
  // /posts/:id` is the author's own post (drafts included) and authenticates via
  // `readCurrentSession`; the ANONYMOUS reads are the /public/* routes below.
  //
  // ⚠️ M0's `GET /posts` stub feed is GONE, not moved — it answered a literal
  // `{posts: []}`, and this is NOT that route come back. #78 gives `GET /posts`
  // real, author-scoped behavior (every status, hidden included — see
  // routes/posts-mine.ts): the "a route that lies is worse than one that does
  // not exist" lesson still holds, it's just a different route earning the path.
  { method: "POST", pattern: "/posts", handler: handleCreatePost },
  { method: "PATCH", pattern: "/posts/:id", handler: handleUpdatePost },
  // Owner hard-delete (content-deletion + media-reclamation, Task 1). Cascades
  // post_tags/comments/reactions via FK; see src/routes/posts.ts's
  // handleDeletePost header for the tag-read-before-delete ordering.
  { method: "DELETE", pattern: "/posts/:id", handler: handleDeletePost },

  // #61 follow-up — the author's own hide/unhide (community#66's design note,
  // CireSnave's ruling on #26). Three path segments, so there is no
  // dynamic-vs-literal shadow risk with `/posts/:id` below (different segment
  // counts) — unlike `/posts/live`'s note just below, which is a REAL risk.
  { method: "POST", pattern: "/posts/:id/hide", handler: handleHidePost },
  { method: "POST", pattern: "/posts/:id/unhide", handler: handleUnhidePost },

  // ⚠️ MUST come before `GET /posts/:id` below — `/live` is a literal segment
  // under the SAME first path component, and `findRoute` is first-match-wins
  // (see routing.ts's header). Registering it after would let `:id` capture
  // "live" and shadow this route with the session-gated author-post handler.
  //
  // The unauthenticated per-post live-update channel (M2.3b-live) — Origin-
  // checked (WS carries cookies, bypasses CORS) but deliberately NOT session-
  // gated: the post is public, its frames are content-free ({type} only), and
  // any viewer of a public post may subscribe. See src/routes/posts-live.ts.
  { method: "GET", pattern: "/posts/live", handler: handlerPostsLive },

  // #78 — the author's own post, by SLUG rather than id (the owner-visible
  // fallback [handle]/[slug].astro tries on its public 404). ⚠️ MUST come
  // before `GET /posts/:id` below, same reasoning as `/posts/live` just
  // above: `by-slug` is one literal path segment under the SAME first
  // component, and `findRoute` is first-match-wins — registering it after
  // would let `:id` capture "by-slug" and this route would never be reached.
  // test/posts-mine.test.ts pins this directly, not just by registration
  // order. See routes/posts-mine.ts.
  { method: "GET", pattern: "/posts/by-slug", handler: handleGetPostBySlug },
  { method: "GET", pattern: "/posts/:id", handler: handleGetPost },

  // #78 — every one of the caller's own posts, any status (draft, published,
  // hidden). Same author-scoped/no-store shape as `GET /posts/:id`, GET so
  // no dynamic-vs-literal shadow risk with it (different segment count) or
  // with `POST /posts` above (different method). See routes/posts-mine.ts.
  { method: "GET", pattern: "/posts", handler: handleListMyPosts },

  // The viewer's own profile state (M2.1). The handle is chosen at signup
  // (see routes/signup.ts) — there is no more post-signup "choose a handle"
  // route; `POST /profile/username` is gone, not moved.
  { method: "GET", pattern: "/profile/me", handler: handleGetMe },

  // Social-graph writes (M2.1). The literal `DELETE /follows/:followeeId` and
  // `POST /follows` share a first segment; no dynamic-vs-literal shadowing
  // exists here (different methods).
  { method: "POST", pattern: "/follows", handler: handleFollow },
  { method: "DELETE", pattern: "/follows/:followeeId", handler: handleUnfollow },

  // The viewer's own follow status for a batch of ids (M2.1). A GET literal —
  // no dynamic-vs-literal shadowing risk with `DELETE /follows/:followeeId`
  // above (different methods) or `POST /follows` (different method).
  { method: "GET", pattern: "/follows/status", handler: handleFollowStatus },

  // The viewer's own reaction toggles for a post + its comments (M2.2) —
  // session-read GET, like /follows/status above. See
  // src/routes/reactions.ts's handleMyReactions.
  { method: "GET", pattern: "/reactions/mine", handler: handleMyReactions },

  // Engagement writes (M2.2). Comment writes purge `post:<id>` — see
  // src/routes/comments.ts's header. PATCH/DELETE own their gates per-handler.
  { method: "POST", pattern: "/comments", handler: handleCreateComment },
  { method: "PATCH", pattern: "/comments/:id", handler: handleUpdateComment },
  { method: "DELETE", pattern: "/comments/:id", handler: handleDeleteComment },

  // Reaction toggles (M2.2) — idempotent both directions, NEITHER purges (spec
  // decision 5). See src/routes/reactions.ts's header.
  { method: "POST", pattern: "/reactions", handler: handleAddReaction },
  { method: "DELETE", pattern: "/reactions", handler: handleRemoveReaction },

  // Moderation report (M4) — a verified member flags a post/comment for
  // review; a target drawing >=3 distinct reporters within 24h is auto-hidden.
  // See src/routes/reports.ts and src/moderation/auto-hide.ts.
  { method: "POST", pattern: "/reports", handler: handleCreateReport },

  // Block / unblock (M4) — interaction-control writes only; the follow/
  // comment/react/feed/notify ENFORCEMENT is a later M4 task. See
  // src/routes/blocks.ts. Same literal-vs-dynamic shape as /follows above
  // (different methods, no shadow risk).
  { method: "POST", pattern: "/blocks", handler: handleBlock },
  { method: "DELETE", pattern: "/blocks/:blockedId", handler: handleUnblock },

  // Attach a reference card to the author's own post (M3.4a). `/references` is a literal segment under
  // `/posts/:id`, same shape as `/hide` above. See src/routes/post-references.ts.
  { method: "POST", pattern: "/posts/:id/references", handler: handleAttachReference },

  // Publish a frozen private reference (M3.5 Q2): needs `confirmed: true`. See src/routes/reference-publish.ts.
  { method: "POST", pattern: "/references/:id/publish", handler: handlePublishPrivateReference },

  // Linking a GitHub App installation (M3.5), dark until configured. See src/routes/github-connection.ts.
  { method: "GET", pattern: "/connections/github", handler: handleGithubConnection },
  { method: "POST", pattern: "/connections/github/start", handler: handleGithubLinkStart },
  { method: "POST", pattern: "/connections/github/complete", handler: handleGithubLinkComplete },
  { method: "POST", pattern: "/connections/github/disconnect", handler: handleGithubDisconnect },

  // GET reads (endpoint/UI audit, 2026-09-24) — /blocks/status mirrors
  // /follows/status exactly (same GET/no-CSRF/readCurrentSession shape); GET
  // /blocks is the viewer's own blocked list, the only way to reach "unblock"
  // without already knowing the blocked user's handle.
  { method: "GET", pattern: "/blocks/status", handler: handleBlockStatus },
  { method: "GET", pattern: "/blocks", handler: handleListBlocks },

  // Account deletion (board item 59 = Option C) — request/cancel only stamp
  // deletion_requested_at; the scrub is a later cron. See src/routes/account.ts.
  { method: "GET", pattern: "/account", handler: handleAccountStatus },
  // R12: has this member accepted the current Terms, and accept them (session-authed; the POST runs the mutating pipeline).
  { method: "GET", pattern: "/account/terms", handler: handleTermsStatus },
  { method: "POST", pattern: "/account/terms", handler: handleAcceptTerms },
  { method: "POST", pattern: "/account/delete", handler: handleRequestDeletion },
  { method: "POST", pattern: "/account/delete/cancel", handler: handleCancelDeletion },

  // #50 Q4 — a barred user's deletion request by emailed token, and the
  // "email me a new link" route. No session exists for a barred user; both
  // POSTs run inline checkOrigin (see src/routes/delete-request.ts).
  { method: "GET", pattern: "/account/delete-request/token", handler: handlePeekDeleteRequestToken },
  { method: "POST", pattern: "/account/delete-request", handler: handleDeleteRequest },
  { method: "POST", pattern: "/account/delete-request/resend", handler: handleDeleteRequestResend },

  // Per-viewer home feed (M2.1) — no-store, never edge-cached.
  { method: "GET", pattern: "/feed", handler: handleFeed },

  // In-app notifications (M2.3a). List + count are session-read GETs; read is a
  // mutating POST (no verified-email gate — clearing your own bell). All scope
  // to recipient_id = session.userId in-query (IDOR boundary).
  { method: "GET", pattern: "/notifications", handler: handleListNotifications },
  { method: "GET", pattern: "/notifications/unread-count", handler: handleUnreadCount },
  { method: "POST", pattern: "/notifications/read", handler: handleMarkRead },

  // Bell BADGE watermark (M2.3c). Opening the bell advances seen_at (clears the
  // badge) via this mutating POST WITHOUT requireVerifiedEmail — same "clear
  // your own bell" reasoning as /notifications/read. A literal segment under
  // /notifications/*, no dynamic-shadow risk. See src/notifications/seen.ts.
  { method: "POST", pattern: "/notifications/seen", handler: handleMarkSeen },

  // Realtime bell upgrade (M2.3b) — a session-read GET, like
  // /notifications/unread-count above, that authenticates inline (origin +
  // session) and forwards the upgrade to the caller's OWN NotifyDO
  // (getByName(session.userId), never a client-supplied id). See
  // src/routes/notifications-ws.ts. The spike's unauthed `/notifications/ws`
  // and its `/notifications/ws-push` trigger (M2.3b Task 0) are gone — replaced
  // by this authed route and (in later tasks) real notify()/mark-read pushes.
  { method: "GET", pattern: "/notifications/ws", handler: handleNotificationsWs },

  // Notification email preferences (M2.3c). GET is a session read; PUT runs the
  // mutating pipeline (verified-email NOT required — opting out must stay open to
  // the unverified). Both scope to session.userId in-query.
  { method: "GET", pattern: "/notification-prefs", handler: handleGetNotificationPrefs },
  { method: "PUT", pattern: "/notification-prefs", handler: handlePutNotificationPrefs },

  // ANONYMOUS reads — what the edge caches. See src/routes/public.ts's header:
  // no session is read here, by construction.
  //
  // ⚠️ These are LITERAL paths under /public/, so they cannot be shadowed by
  // `/posts/:id` above (different first segment). If a literal `/posts/<word>`
  // route is ever added it MUST be registered BEFORE `/posts/:id` — `findRoute`
  // is first-match-wins, and route-protection.test.ts fails loudly if it is not.
  { method: "GET", pattern: "/public/posts", handler: handlePublicPost },
  { method: "GET", pattern: "/public/profile", handler: handlePublicProfile },
  { method: "GET", pattern: "/public/recent", handler: handlePublicRecent },
  { method: "GET", pattern: "/public/discover", handler: handlePublicDiscover },

  // A tag's own keyset page (M2.4c) — same purge-tagged/read-after-write
  // reasoning as /public/discover above (a post's tag set changes on every
  // edit) — and the site-wide tag index. Literal patterns, distinct from
  // each other and from every other /public/* route: no shadow risk. See
  // src/routes/public.ts.
  { method: "GET", pattern: "/public/tag", handler: handlePublicTag },
  { method: "GET", pattern: "/public/tags", handler: handlePublicTags },

  // ANONYMOUS social reads (M2.1) — see src/routes/social-public.ts's header:
  // viewer-independent like the routes above, but NOT edge-cached (they change
  // on every follow), so HYPERDRIVE_FRESH with no cache-tag.
  //
  // ⚠️ `GET /public/comments` lives HERE, not in the edge-cached block above:
  // its handler (src/routes/comments-public.ts) reads HYPERDRIVE_FRESH with no
  // cache-tag, same as the social reads beside it — it is NOT edge-cached.
  { method: "GET", pattern: "/public/social", handler: handlePublicSocial },
  { method: "GET", pattern: "/public/followers", handler: handlePublicFollowers },
  { method: "GET", pattern: "/public/following", handler: handlePublicFollowing },
  { method: "GET", pattern: "/public/authors", handler: handlePublicAuthors },
  { method: "GET", pattern: "/public/comments", handler: handlePublicComments },

  // Anonymous trigram search (M2.4a) — same not-edge-cached shelf as the social
  // reads: HYPERDRIVE_FRESH, no cache-tag, no session. See src/routes/search.ts.
  { method: "GET", pattern: "/public/search", handler: handlePublicSearch },

  // Public reaction counts (M2.2) — anonymous, zero-filled per kind for the
  // post and every comment on it. Same NOT-edge-cached shelf as the social
  // reads above: HYPERDRIVE_FRESH, no cache-tag. See src/routes/reactions.ts.
  { method: "GET", pattern: "/public/reactions", handler: handlePublicReactions },

  // The image upload pipeline: sniff -> cross-check -> quota -> transform to
  // WebP -> content-addressed R2 -> row. Takes RAW image bytes as the body, not
  // multipart — see src/routes/media.ts's header.
  { method: "POST", pattern: "/media", handler: handleUploadMedia },

  // #61 — media that the visibility hook moved out of the public bucket.
  // Session-and-Access-authed inline (neither trust domain alone is right: the
  // AUTHOR of hidden content reaches this via a member session, an admin via
  // Access) — see src/routes/media-restricted.ts's header for the full
  // authorization story, including the legal-hold two-person-grant path.
  { method: "GET", pattern: "/media/restricted/:sha256", handler: handleGetRestrictedMedia },

  // The Access-gated admin surface (M4 2a). Authenticates via Cloudflare
  // Access (src/admin/require-admin.ts), a DIFFERENT trust domain from the
  // member-session pipeline above — a member session confers no admin
  // authority. See src/routes/admin.ts.
  { method: "GET", pattern: "/admin/whoami", handler: handleAdminWhoami },

  // The moderation review queue (M4 2b-i) — same Access trust domain as
  // /admin/whoami above. Deliberately reads HIDDEN rows (see
  // src/moderation/queue.ts's header); the ONLY thing that makes that safe is
  // that this route is reachable exclusively through requireAdmin.
  // test/admin-queue-route.test.ts asserts that property directly.
  { method: "GET", pattern: "/admin/queue", handler: handleAdminQueue },

  // The three content decisions (M4 2b-ii, spec §4.3) — same Access trust
  // domain as /admin/queue. ⚠️ THE FIRST NON-GET ADMIN ROUTE: it does NOT run
  // runMutatingPipeline (that authenticates a member session; an admin is an
  // Access principal), so it is listed in PIPELINE_EXEMPT and defends itself
  // with an inline checkOrigin — see handleAdminDecision and the note in
  // src/admin/require-admin.ts on why an Access assertion alone is not enough.
  { method: "POST", pattern: "/admin/decision", handler: handleAdminDecision },

  // #61 — the two-person grant for legally-held media. Same Access trust
  // domain and same inline-checkOrigin shape as /admin/decision above: an
  // admin REQUESTS, a DIFFERENT admin APPROVES (handleApproveMediaAccess /
  // approveMediaAccess refuse a self-approval), and only the approved grant
  // lets /media/restricted/:sha256 serve a held object.
  { method: "POST", pattern: "/admin/media-access-requests", handler: handleRequestMediaAccess },
  { method: "POST", pattern: "/admin/media-access-requests/:id/approve", handler: handleApproveMediaAccess },

  // GET read (endpoint/UI audit, 2026-09-24) — every UNAPPROVED request, the
  // admin UI's data source. Distinct method from the POST literal above, no
  // shadow risk.
  { method: "GET", pattern: "/admin/media-access-requests", handler: handleListMediaAccessRequests },

  // `GET /admin/dsa-notices` (Part of #113, Task 4) — every CONFIRMED,
  // unresolved DSA notice. Same Access trust domain/GET shape as
  // /admin/media-access-requests directly above; resolved by POST
  // /admin/decision (src/moderation/decide.ts), in the same transaction as
  // the ruling.
  { method: "GET", pattern: "/admin/dsa-notices", handler: handleListDsaNotices },

  // `POST /admin/dsa-notices/:id/close` — addendum (PM ruling, 2026-10-01):
  // closes ONE notice whose target was deleted by its author before a
  // decision (schema option B — SET NULL + target_kind + target_label,
  // migration 0020). Same Access trust domain/inline-checkOrigin shape as
  // /admin/decision and the media-access-requests routes above.
  { method: "POST", pattern: "/admin/dsa-notices/:id/close", handler: handleCloseOrphanedDsaNotice },

  // DMCA notices (R9): the confirmed-notice list and a moderator's two decisions.
  // Same Access trust domain / inline-checkOrigin shape as the DSA routes above.
  { method: "GET", pattern: "/admin/dmca-notices", handler: handleListDmcaNotices },
  { method: "POST", pattern: "/admin/dmca-notices/:id/takedown", handler: handleDmcaTakedown },
  { method: "POST", pattern: "/admin/dmca-notices/:id/reject", handler: handleDmcaReject },
  { method: "POST", pattern: "/admin/dmca-notices/:id/claimant-sued", handler: handleDmcaClaimantSued },
  { method: "POST", pattern: "/admin/dmca-notices/:id/withdraw", handler: handleDmcaWithdraw },

  // Notice outbox PR 3 — the undelivered-notices list and RESEND. Same Access
  // trust domain / inline-checkOrigin shape as /admin/dsa-notices above.
  { method: "GET", pattern: "/admin/notices/undelivered", handler: handleAdminListUndeliveredNotices },
  { method: "POST", pattern: "/admin/notices/:id/resend", handler: handleAdminResendNotice },

  // #61 — the one-off backfill for media already public despite belonging to
  // already-hidden content. Same Access trust domain/shape as the routes
  // above. Run once after this PR's deploy; safe to re-run (idempotent).
  { method: "POST", pattern: "/admin/backfill-hidden-media", handler: handleBackfillHiddenMedia },

  // #113 plan A — the account half of the ladder. Same Access trust domain
  // and inline-checkOrigin shape as /admin/decision. NOT linked from the
  // decision form (spec decision #3); the queue links to the account page.
  { method: "GET", pattern: "/admin/accounts/:handle", handler: handleAdminGetAccount },
  { method: "POST", pattern: "/admin/accounts/:handle/actions", handler: handleAdminAccountAction },
  { method: "POST", pattern: "/admin/accounts/:handle/terminate", handler: handleAdminTerminateAccount },

  // account-legal-hold spec §3 T3 — manual impose/release. Same Access trust
  // domain and inline-checkOrigin shape as the routes above.
  { method: "POST", pattern: "/admin/accounts/:handle/holds", handler: handleAdminImposeAccountHold },
  { method: "POST", pattern: "/admin/accounts/:handle/holds/:id/release", handler: handleAdminReleaseAccountHold },

  // #113 plan B — the appeal list and its resolution. Same Access trust domain
  // and inline-checkOrigin shape as /admin/decision.
  { method: "GET", pattern: "/admin/appeals", handler: handleAdminListAppeals },
  { method: "POST", pattern: "/admin/appeals/:id/resolve", handler: handleAdminResolveAppeal },
  // Security alerting (spec §2.6 N6, F2) — same Access trust domain as /admin/whoami.
  // Both GET: the ref lookup appends an audit row (R4); the held list writes nothing.
  { method: "GET", pattern: "/admin/security/account-ref/:ref", handler: handleAdminSecurityRef },
  { method: "GET", pattern: "/admin/security/held", handler: handleAdminSecurityHeld },

  // #113 plan B — appeals. by-token is session-less (the emailed token is the
  // authority) and defends itself with inline checkOrigin; the signed-in POST
  // runs the pipeline, so a barred session is refused and uses its token.
  { method: "GET", pattern: "/appeals/token", handler: handlePeekAppealToken },
  { method: "POST", pattern: "/appeals/by-token", handler: handleAppealByToken },
  { method: "POST", pattern: "/appeals", handler: handleAppealSignedIn },
  { method: "GET", pattern: "/appeals/for-post/:postId", handler: handleAppealForPost },

  // TEST-ONLY. `handleTestRoute` returns null when `TEST_ROUTES` is unset (i.e.
  // in production), and we fall through to the SAME notFoundResponse() every
  // unmatched path gets — so the route is indistinguishable from one that does
  // not exist. Do not turn this into a 403. See src/routes/__test.ts.
  {
    method: "GET",
    pattern: "/__test/last-verify-token",
    handler: async (request, env, ctx) =>
      (await handleTestRoute(request, env, ctx)) ?? notFoundResponse(),
  },

  // TEST-ONLY (#70). Same null-means-404 contract and same handler as above.
  {
    method: "GET",
    pattern: "/__test/last-reset-token",
    handler: async (request, env, ctx) =>
      (await handleTestRoute(request, env, ctx)) ?? notFoundResponse(),
  },

  // TEST-ONLY (handle-at-signup Task 8). Same null-means-404 contract as
  // above, and the same handler — it dispatches on method+pathname itself.
  // See src/routes/__test.ts for why this one is a POST with an inline
  // checkOrigin rather than the pipeline.
  {
    method: "POST",
    pattern: "/__test/reap-unverified",
    handler: async (request, env, ctx) =>
      (await handleTestRoute(request, env, ctx)) ?? notFoundResponse(),
  },

  // TEST-ONLY (content-deletion + media-reclamation, Task 4). Same
  // null-means-404 contract and same handler as the two above — see
  // src/routes/__test.ts.
  {
    method: "POST",
    pattern: "/__test/reap-orphan-media",
    handler: async (request, env, ctx) =>
      (await handleTestRoute(request, env, ctx)) ?? notFoundResponse(),
  },

  // TEST-ONLY (board item 59 = Option C). Same null-means-404 contract and
  // same handler as the two above — see src/routes/__test.ts.
  {
    method: "POST",
    pattern: "/__test/anonymise-accounts",
    handler: async (request, env, ctx) =>
      (await handleTestRoute(request, env, ctx)) ?? notFoundResponse(),
  },

  // TEST-ONLY (Part of #113). Same null-means-404 contract and same handler
  // as /__test/last-reset-token above.
  {
    method: "GET",
    pattern: "/__test/last-dsa-token",
    handler: async (request, env, ctx) =>
      (await handleTestRoute(request, env, ctx)) ?? notFoundResponse(),
  },

  // TEST-ONLY (S26, e2e/tags.spec.ts): ages an account past the tag-creation gate.
  // Same null-means-404 contract and handler as the seams around it.
  {
    method: "POST",
    pattern: "/__test/age-account",
    handler: async (request, env, ctx) =>
      (await handleTestRoute(request, env, ctx)) ?? notFoundResponse(),
  },

  // TEST-ONLY (#113 plan B, e2e/appeal.spec.ts). Same null-means-404 contract
  // and same handler as the POST seams above — see src/routes/__test.ts.
  {
    method: "POST",
    pattern: "/__test/mint-action-token",
    handler: async (request, env, ctx) =>
      (await handleTestRoute(request, env, ctx)) ?? notFoundResponse(),
  },

  // TEST-ONLY (#156, e2e/security-ledger.spec.ts). Same null-means-404 contract
  // and same handler as above. The POST is a mutating seam with an inline
  // checkOrigin (PIPELINE_EXEMPT); the GET is read-only.
  {
    method: "POST",
    pattern: "/__test/web-purge-bad-secret",
    handler: async (request, env, ctx) =>
      (await handleTestRoute(request, env, ctx)) ?? notFoundResponse(),
  },
  {
    method: "GET",
    pattern: "/__test/security-ledger",
    handler: async (request, env, ctx) =>
      (await handleTestRoute(request, env, ctx)) ?? notFoundResponse(),
  },
];
