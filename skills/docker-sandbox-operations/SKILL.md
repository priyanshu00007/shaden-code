---
name: docker-sandbox-operations
description: Operate disposable, resource-limited development containers safely.
---

# Docker Sandbox Operations

- Use pinned/approved images.
- Run as non-root.
- Set CPU, memory, PID and disk limits.
- Use a dedicated workspace volume with least privilege.
- Do not mount Docker socket, home directory or cloud credentials.
- Disable network by default; use explicit allowlists.
- Set timeouts and kill abandoned containers.
- Capture bounded logs and exit status.
- Remove containers and temporary resources after task completion.
