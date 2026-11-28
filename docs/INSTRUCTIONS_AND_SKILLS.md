# Instructions, Rules, Skills and Memory

These are separate concepts and should not be conflated.

## Instruction layers
1. Platform policy: non-overridable security and product constraints.
2. Organization policy: team conventions and compliance.
3. Project instructions: architecture, framework, commands and coding style.
4. Agent instructions: role, responsibilities and workflow.
5. Task instructions: requested outcome and acceptance criteria.
6. Tool descriptions: when and how a tool may be used.

Higher-trust policy must not be overridden by lower-trust repository content or model output.

## Skills
A skill is reusable procedural knowledge. It is not executable authority and it does not grant permissions. A skill may explain a workflow and recommend tools; the policy engine still decides what the agent may do.

Recommended starter skills:
- repository-analysis
- typescript-engineering
- fastify-api-development
- react-frontend-development
- prisma-postgresql
- debugging-and-log-analysis
- test-driven-development
- code-review
- security-review
- documentation
- git-workflow
- docker-sandbox-operations

## Skill loading
Load a skill only when relevant to the task. Include a short skill description in the agent's discovery context; load full instructions when selected. Version skills and record which version was used for each run.

## Memory
Separate:
- project facts (stack, commands, architecture)
- task history (what was changed and why)
- user preferences
- transient conversation context

Memory is untrusted data, may be stale, and must never override platform security policy. Provide users with visibility and deletion controls. Do not store secrets in memory.
