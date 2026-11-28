# Agent Evaluation and Quality

Create a fixed evaluation set before tuning prompts.

Each case should include:
- task prompt
- repository fixture
- expected behavior
- allowed tools
- expected files or invariants
- verification command
- severity-weighted grading rubric

Measure:
- task success with tests passing
- regression rate
- patch acceptance rate
- tool-call validity
- unnecessary tool calls
- latency and cost
- review precision/recall
- policy violations

Run evaluations when changing prompts, skills, provider models, tool schemas or runtime logic. Keep a human-reviewed regression suite.
