# Tool registry and execution

Each tool definition must include:
- stable name and version
- concise description of when to use it
- Zod input schema
- permission scope
- risk level
- timeout and resource limits
- executor implementation
- output schema
- audit metadata

Execution sequence:
`parse -> resolve tool -> authorize user/agent -> policy check -> approval gate -> execute -> validate output -> audit -> return`

Suggested first tools:
- `list_files`
- `read_file`
- `search_files`
- `write_file`
- `apply_patch`
- `git_status`
- `git_diff`
- `run_tests`
- `run_typecheck`
- `run_lint`

Add shell execution only after sandboxing exists. Never implement `execute_command` as `child_process.exec` inside the API process.
