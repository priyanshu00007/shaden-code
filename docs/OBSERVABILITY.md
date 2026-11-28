# Observability

## Logs
Use structured Pino logs. Include requestId, taskId, agentRunId, toolExecutionId, provider, model and duration where applicable. Redact credentials and sensitive prompt data.

## Traces
Use OpenTelemetry spans for:
- HTTP request
- queue wait
- task execution
- context assembly
- provider call
- tool authorization
- tool execution
- verification stage

Propagate trace context across queue boundaries.

## Metrics
- task count by status
- task completion/failure/timeout rate
- queue wait duration
- model latency and token usage
- estimated cost per task/provider/model
- tool success/failure/latency
- sandbox CPU/memory and termination count
- verification pass rate
- approval wait duration

## Dashboards
Create dashboards for API health, queue/worker health, provider health, sandbox health, task quality and cost.
Do not put user secrets or raw source code in metric labels.
