-- Up Migration
-- M3.5 linking a GitHub App installation to an account (design B, pm-web 2026-12-28). ADDITIVE: two new tables.
-- github_installations holds no secret (PM ruling Q1): the installation id, proven to belong to the GitHub user who
-- authorised. github_link_states holds one pending authorisation: a hash of the state and the session, and the PKCE
-- verifier, for ten minutes.
CREATE TABLE github_installations (
  user_id         uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  installation_id bigint NOT NULL UNIQUE,
  github_user_id  bigint NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE github_link_states (
  state_hash    text PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_verifier text NOT NULL,
  expires_at    timestamptz NOT NULL
);

-- Down Migration
-- Never automated (docs/runbooks/deploy.md).
DROP TABLE IF EXISTS github_link_states;
DROP TABLE IF EXISTS github_installations;
