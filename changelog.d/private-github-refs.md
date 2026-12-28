kind: private GitHub references, built dark
---
M3.5: an author can link their own GitHub App installation (`/settings/github`; OAuth with PKCE, a single-use state bound to the
session; only an installation on the user's own personal account, never an `installation_id` from a URL) and attach cards for
private repositories from it. Such a row is private, owned, frozen at birth and never shared across authors; until the author
publishes a copy (which still asks first), readers see only its title and source. Public reads are now minted from one pinned installation (`GITHUB_PUBLIC_INSTALLATION_ID`) and return nothing
unless GitHub says the repository is public. NEW MIGRATION 0047 (`apps/api/migrations/0047_github_installations.sql`), to apply
before the deploy. Off until the settings in `docs/runbooks/register-github-app.md` exist.
