kind: css-what override for three Dependabot alerts, weekly npm bumps
---
- `css-what` is forced to `^8.1.0` through a pnpm override (GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff). It reaches the build through `svgo` 4.1.0, the latest release, which still pins `^7`. Checked by optimising one SVG with style selectors under 7.0.0 and 8.1.0: identical output.
- Weekly npm bumps from Dependabot #344: `astro` 7.5.1, `@playwright/test` 1.66.0, `@types/node` 26.6.12; `pnpm-lock.yaml` regenerated. `@astrojs/cloudflare` stays at 14.4.10: 15.0.0 replaces the Wrangler configuration and deploy path (`docs/ROADMAP.md` row R14 is the migration).
