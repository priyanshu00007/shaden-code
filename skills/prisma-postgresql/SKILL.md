---
name: prisma-postgresql
description: Safely design and evolve relational schemas and queries using Prisma and PostgreSQL.
---

# Prisma and PostgreSQL

1. Inspect the current Prisma schema and migration history.
2. Model relationships, uniqueness, nullability and deletion behavior explicitly.
3. Add indexes based on query patterns, not speculation.
4. Use transactions for multi-step invariants.
5. Avoid N+1 query patterns and unbounded result sets.
6. Never edit an applied migration in a shared environment.
7. Generate and inspect migrations before applying.
8. Add tests for constraints and important query behavior.
