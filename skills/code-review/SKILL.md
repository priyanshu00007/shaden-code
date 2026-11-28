---
name: code-review
description: Review a patch for concrete correctness, security, reliability and maintainability defects.
---

# Code Review

1. Inspect the full diff and surrounding code.
2. Prioritize defects over style preferences.
3. Verify data flow, authorization, validation and error paths.
4. Check concurrency, transactions, retries and idempotency where relevant.
5. Check tests and identify missing edge cases.
6. Report only actionable findings with file, line, severity, evidence and impact.
7. Do not report speculative issues as confirmed.
8. Separate blocking findings from suggestions.
