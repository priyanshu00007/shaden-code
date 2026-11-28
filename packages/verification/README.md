# Verification pipeline

Verification must be independent of the coding agent's self-report.

Suggested stages:
1. Formatting/lint
2. Typecheck
3. Unit tests
4. Integration tests
5. Build
6. Dependency and secret scanning
7. Optional browser/E2E checks
8. Diff review

Store command, exit code, duration, bounded stdout/stderr, environment and artifact references.
Never mark a task verified merely because the agent says it is done.
