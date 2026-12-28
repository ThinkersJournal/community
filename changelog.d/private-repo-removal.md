kind: removing a repository revokes its private copies
---
The daily pass now asks GitHub for each repository an author holds private copies from, using their installation. A repository
taken out of the installation (a 404) revokes those copies, which are purged 30 days later, as on disconnect. Still off with
the rest of the private connector.
