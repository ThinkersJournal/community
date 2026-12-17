-- Up Migration
-- M3.5 private-resource lifecycle (design docs/superpowers/specs/2026-12-16-m3-5-private-resources-design.md; PM rulings
-- Q1/Q3/Q4 of 2026-12-16). ADDITIVE: two nullable columns and a relaxed CHECK, so the old code runs against it unchanged.
--
-- revoked_at: set when access to a PRIVATE reference is lost; a daily pass deletes the captured content 30 days later and
--   keeps the row as the card shell ("access lost").
-- frozen_at: the kill-switch stamp; a frozen reference is snapshot-only and the refresh sweep skips it.
--
-- visibility moves from CHECK ('public') to CHECK ('public','private'). The dedupe constraint is NOT touched here: it is
-- still (kind, resource_key, content_hash), so a private row must carry a content_hash no public row can share.
-- owner_user_id: the author a PRIVATE row belongs to (no source_connections table: PM ruling Q1). published_at: the author
--   confirmed publishing the frozen copy (CireSnave, board 670); until then a non-owner sees title and source only.
ALTER TABLE "references"
  ADD COLUMN revoked_at    timestamptz,
  ADD COLUMN frozen_at     timestamptz,
  ADD COLUMN owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN published_at   timestamptz;

ALTER TABLE "references" DROP CONSTRAINT references_visibility_public;
ALTER TABLE "references"
  ADD CONSTRAINT references_visibility_valid CHECK (visibility IN ('public', 'private'));

-- Down Migration
-- Never automated (docs/runbooks/deploy.md); would fail while a private row exists.
ALTER TABLE "references" DROP CONSTRAINT IF EXISTS references_visibility_valid;
ALTER TABLE "references" ADD CONSTRAINT references_visibility_public CHECK (visibility = 'public');
ALTER TABLE "references" DROP COLUMN IF EXISTS published_at, DROP COLUMN IF EXISTS owner_user_id, DROP COLUMN IF EXISTS frozen_at, DROP COLUMN IF EXISTS revoked_at;
