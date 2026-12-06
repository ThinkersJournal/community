kind: harden IPv6 translated-range check
---
The IPv6 address check now also covers the IPv4-translated range (RFC 2765), applying the IPv4 rules to the embedded address; tests cover private and public embedded addresses. Verified by CI on this PR.
