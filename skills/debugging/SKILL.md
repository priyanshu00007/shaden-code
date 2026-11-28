---
name: debugging
description: Diagnose failures using reproducible evidence and minimal changes.
---

# Debugging

1. Reproduce the issue or identify the exact failing command.
2. Capture bounded logs, stack trace and environment details without secrets.
3. Identify the smallest failing unit.
4. Form a testable hypothesis.
5. Add or run a regression test.
6. Make the smallest fix.
7. Rerun the failing test and relevant broader checks.
8. Explain root cause, fix and residual risks.
Never claim a fix worked without rerunning the reproduction or test.
