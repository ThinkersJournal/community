# M3.5 private resources: design note (draft for review)

**Status:** draft, 2026-12-16. No code. ROADMAP R11 / plan task M3.5 (`docs/superpowers/plans/2026-10-25-m3-reference-engine-plan.md`).
Author: community lane; reviewers: PM and pm-web (any change to `apps/api/src/references/guarded-fetch.ts` needs an [ASK] first).

## 1. What is already decided (not reopened here)

From `docs/superpowers/specs/2026-07-13-community-platform-design.md` (decisions 3 and 17, section 2 "Auth & sessions", mitigation 3) and
`docs/superpowers/specs/2026-11-09-m3-connector-contract.md` sections 3.4 and 4:

- Private references **freeze to snapshot by default**; keeping one live is an opt-in.
- Private resources are **never de-duplicated across authors**; rows are keyed by the owning connection (`owner_connection_id`, nullable and always null today).
- A **kill-switch** drops a private reference to snapshot-only on a material change.
- **30 days after the token is revoked, the captured private content is purged**; the card shows "access lost".
- Connection secrets are **AES-256-GCM envelope-encrypted**: root key in a Workers Secret, `key_version` for rotation, decrypted in memory only at fetch-live, per batch.
- `references.visibility` is `CHECK (visibility = 'public')` today; M3.5 relaxes it by a migration.
- Launch is public-only; M3.5 is a fast-follow (Q1, answered 2026-11-07).

## 2. Open questions this note needs answered before code

1. **What is actually stored per connection?** (inference from `apps/api/src/references/github-installation-auth.ts`, not yet confirmed with the PM.) The GitHub connector mints short-lived installation tokens from the App key and `GET /app/installations`; if private-repo access also goes through installations, the per-user secret may be only an installation id (not a secret), and envelope encryption would apply to nothing but a future OAuth user token. Decide: does M3.5 need `source_connections` secrets at all for GitHub, or only for sources that issue user tokens?
2. **Whose access is checked at view time?** A private card on a public post leaks the content to every reader. The design spec's answer is snapshot-by-default; this note proposes the card render **title and source only** to non-owners until the author explicitly publishes the frozen snapshot per reference. Needs CireSnave via the PM (product and legal exposure).
3. **Kill-switch trigger:** "material change" is undefined. Proposal: any `access` transition to `forbidden` or `gone`, or a visibility change reported by the connector, flips the reference to snapshot-only and stamps `frozen_at`.
4. **Retention interplay:** the 30-day purge versus the 1-year orphan-reference floor (PM ruling 2026-11-16) and moderation snapshots: private content captured in `moderation_snapshots` follows the moderation retention, not the purge. Needs a PM ruling.

## 2a. Rulings (2026-12-16)

- **Q1 (PM, via pm-web): approved.** For GitHub, store only the installation id (not a secret); no `source_connections` ciphertext until a source that issues user tokens exists.
- **Q2 (CireSnave, board 670): A, with one condition.** Non-owners see title and source only until the author publishes a frozen snapshot per reference. CireSnave, verbatim: "we should ask for confirmation from the user when they publish since they are making something private public". So **publishing a frozen copy first asks the author to confirm, in words saying they are making private content public; a publish request without that confirmation does nothing** (no state change, no content exposed). Tests: publish without confirmation changes nothing; publish with it sets the published marker; a non-owner never sees private content before it.
- **Q3 (PM): approved.** Any `access` transition to `forbidden` or `gone`, or a connector-reported visibility change, flips the reference to snapshot-only and stamps `frozen_at`.
- **Q4 (PM): A.** Captured private content is purged 30 days after revocation; `moderation_snapshots` keep the moderation retention and the one-year floor.

## 3. Proposed shape (for review)

- Migration (PM numbers it, applies it): `source_connections(id, user_id, kind, key_version, ciphertext, created_at, revoked_at)`; `references.visibility` check relaxed to `('public','private')`; `owner_connection_id` FK; `frozen_at`. Applied migrations stay byte-identical.
- Dedupe unique index stays public-only (private rows can never match: the visibility check already guarantees it).
- Refresh sweep (behind `REFERENCE_REFRESH`) skips private rows unless the opt-in is set; GC and purge run in the same daily job.
- Purge: a revoke stamps `revoked_at`; a daily pass deletes captured content where `revoked_at < now() - 30 days`, keeping the card shell with "access lost".
- Door rules: private fetches use the authenticated-API path of the guarded fetch, which is already `api.github.com` only; **no door change is proposed**.

## 4. Tests to write first (red first)

Cross-author isolation (author B never resolves author A's private row); freeze default; kill-switch on `forbidden`; purge at day 30 and not at day 29; ciphertext never logged; `key_version` rotation round-trip; non-owner render shows no private content.

## 5. Not in this note

Registering anything with GitHub (CireSnave's), YouTube and X (M3.7, M3.8), GitLab (closed, A2).

— lane: community
