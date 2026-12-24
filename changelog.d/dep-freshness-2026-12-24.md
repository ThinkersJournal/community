kind: chore: direct npm dependencies to latest (typescript 7 held)
---
Bumped nine direct dependencies to their latest releases: `apps/api` `@cloudflare/vitest-plugin` 1.13.2 and `wrangler` 4.177.0; `apps/web` `astro` 7.5.3, `@cloudflare/config` 1.3.1, `@playwright/test` 1.66.1, `cf` 1.4.0, `fast-xml-parser` 5.12.2 and `wrangler` 4.177.0; `packages/markdown` `shiki` 4.8.2; root `@playwright/test` range raised to ^1.66.1. `pnpm-lock.yaml` regenerated.

`typescript` stays 6.0.3: `@astrojs/check` 0.9.12 (latest) declares peer `typescript ^5.0.0 || ^6.0.0`, so 7.x would need a peer override, which this change does not make.

Not run locally (the build-slot queue never freed); CI (`test / build / typecheck`) is the first typecheck and build.
