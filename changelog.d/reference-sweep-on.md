kind: reference refresh sweep turned on
---
`REFERENCE_REFRESH` is now `"1"` in `apps/api/wrangler.jsonc`: the cron tick queues due references, a view wakes a dormant one, and the daily run removes orphan references and purges revoked private content. Rollback: set the flag to `"0"`.
