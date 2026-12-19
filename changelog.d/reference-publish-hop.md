kind: feat: web hop for publishing a private reference, POST /api/reference-publish
---
The browser can now reach the owner-only publish route for a private reference through the web Worker. The hop forwards the session, origin and CSRF token, checks the id, and returns the api answer unchanged; it never sets the confirmation itself.
