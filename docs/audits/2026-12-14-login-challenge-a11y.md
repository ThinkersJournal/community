# Login challenge widget: keyboard reach and WCAG 2.2 SC 3.3.8 (ROADMAP S10)

Checked 2026-12-14 against `origin/main` 7e03fe81.

## Method and limits

A local page built from `apps/web/src/pages/login.astro`'s challenge-state markup, its styles,
`global.css`, and the real `scripts/turnstile-error.ts` (types stripped), loading the real
`challenges.cloudflare.com/turnstile/v0/api.js` with Cloudflare's public test keys, driven by keyboard
only in Chrome. Production was only read (the script tags of `/signup`); no setting changed and no login
was attempted.

Not covered: the production site key and its risk scoring, Firefox and Safari, and any screen reader.

## Result

| Check | Result |
|---|---|
| Tab from the password field reaches the widget checkbox, with a visible focus ring | pass |
| Space solves a forced interactive challenge (key `3x00000000000000000000FF`) and a token is set | pass |
| Tab continues through the widget to Submit; Shift+Tab goes back | pass |
| "Tap to retry" is reachable by Tab and works with Enter | pass. Focus drops to `body` when the note hides; the next Tab reaches Submit |
| "Tap to retry" appears when the widget errors | **fail**, fixed with this record (below) |
| SC 3.3.8: the challenge asks for no memorising, transcribing or puzzle | pass, on Cloudflare's statement: "There will be no images or text to decipher" (widget concepts page). Cloudflare states Turnstile is WCAG 2.2 AA compliant |
| SC 3.3.8: the password can be filled by a password manager or pasted | pass: no paste handler on the field; `autocomplete` added with this record |

SC 3.3.8 (Level AA) verdict: met, on the evidence and limits above.

## Defect found: the error callbacks could be missed

Turnstile looks up `data-error-callback` by name when it renders. `api.js` was `async` and sat before
the module that defines the callbacks. With the module delayed 3 s and the always-fail key
`2x00000000000000000000AB`: 3 of 3 runs threw `Uncaught TurnstileError` 600010 and left the retry note
hidden; with no delay 3 of 3 showed it. It also happened once with no forced delay.

Fix, on all six pages that load Turnstile (login, signup, forgot password, resend deletion link, DMCA
report, DSA notice): the module script comes first and `api.js` is `defer` without `async`. The same
harness then showed the note in 6 of 6 runs, 3 of them delayed.
`apps/web/test/turnstile-script-order.node.test.ts` pins the order.

## Already known and accepted

There is no sign-in path without Turnstile (design note
`docs/superpowers/specs/2026-10-11-login-turnstile-challenge-design.md` §6, DECIDED 3).
