kind: fix
---
The Turnstile "Tap to retry" note could stay hidden: `api.js` was `async` and could render the widget before the
page's error callbacks existed. All six pages that load the widget now define the callbacks first and load `api.js`
with `defer` only (pinned by `apps/web/test/turnstile-script-order.node.test.ts`). The login form also gained
`autocomplete` hints for password managers. The keyboard and WCAG 2.2 SC 3.3.8 check of the login challenge
(ROADMAP S10) is recorded in `docs/audits/2026-12-14-login-challenge-a11y.md`.
