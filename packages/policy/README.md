# Policy and permissions

Use deny-by-default authorization.

Example permission scopes:
- `workspace:read`
- `workspace:write`
- `git:read`
- `git:write`
- `test:run`
- `shell:run`
- `network:restricted`
- `secrets:use`
- `deployment:preview`
- `deployment:production`

Suggested risk classes:
- low: read files, inspect git status
- medium: edit workspace files, run tests
- high: install packages, broad network access, delete files, modify lockfiles
- critical: production deploy, access production data, use or export secrets

Policy checks must include user, organization, project, agent, task, tool, workspace and environment. A model's instruction cannot grant itself permissions.
