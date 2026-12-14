kind: css-what override for three Dependabot alerts
---
- `css-what` is forced to `^8.1.0` through a pnpm override (GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff). It reaches the build through `svgo` 4.1.0, the latest release, which still pins `^7`. Checked by optimising one SVG with style selectors under 7.0.0 and 8.1.0: identical output.
