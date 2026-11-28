# Workspace abstraction

The agent runtime must not access the host filesystem directly.

Define a workspace interface:
- listFiles(path)
- readFile(path)
- writeFile(path, content)
- applyPatch(path, patch)
- search(query, paths)
- getGitStatus()
- getGitDiff()
- createCheckpoint()
- restoreCheckpoint()

Validate paths against the workspace root and defend against traversal and symlink escapes.
Implement a local development workspace first for trusted tests, then a sandbox-backed workspace for untrusted model execution.
