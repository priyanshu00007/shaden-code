---
name: security-review
description: Review code and architecture for exploitable security weaknesses.
---

# Security Review

Check:
- authentication and authorization boundaries
- tenant isolation and object ownership
- injection and unsafe deserialization
- path traversal and symlink handling
- secrets exposure and logging
- SSRF and network egress
- dependency and supply-chain risks
- unsafe shell execution
- sandbox escape surfaces
- rate limits and resource exhaustion

For each finding include evidence, attacker prerequisites, impact, severity and remediation. Do not claim exploitability without evidence.
