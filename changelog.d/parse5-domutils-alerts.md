kind: chore(deps): clear the parse5 and domutils alerts; direct npm deps to latest
---
Clears the open runtime alerts for `parse5` (7.3.0 to 8.1.1) and `domutils` (3.2.2 to 4.1.2). `parse5` comes only from the
test parser `rehype-parse` in `packages/markdown`; refreshing `hast-util-from-html` to 2.1.0 was enough. `domutils` comes from
Astro's `svgo`, which still asks for `css-select` 6, so a root override moves `css-select` to 7.0.0 (checked by running svgo's
two selector plugins against it).

Direct dependencies: `@cloudflare/vite-plugin` 2.2.3, `@shikijs/langs`, `@shikijs/rehype` and `@shikijs/themes` 4.8.2, and
`@fontsource-variable/fraunces` and `@fontsource-variable/inter` 6.0.1 (a major release; the family names are unchanged).
This carries the Dependabot #357 bumps. TypeScript stays 6.0.3 (`@astrojs/check` does not accept 7). The `docs/ROADMAP.md`
header and production lines are re-read.
