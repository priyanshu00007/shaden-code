import type {
  MessageRecord,
  OrganizationSummary,
  ProjectRecord,
  PublicUser,
  TaskEventRecord,
  TaskRecord,
  TaskUsageRecord,
} from "@devmind/database";
import type { TaskEvent } from "@devmind/contracts";

export function toUserResponse(user: PublicUser) {
  return {
    id: user.id,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toOrganizationResponse(organization: OrganizationSummary) {
  return {
    id: organization.id,
    name: organization.name,
    slug: organization.slug,
    role: organization.role,
  };
}

export function toProjectResponse(project: ProjectRecord) {
  return {
    id: project.id,
    organizationId: project.organizationId,
    name: project.name,
    slug: project.slug,
    description: project.description,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

export function toUsageResponse(usage: TaskUsageRecord | null) {
  if (!usage) {
    return null;
  }
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.inputTokens + usage.outputTokens,
    modelCalls: usage.modelCalls,
    updatedAt: usage.updatedAt.toISOString(),
  };
}

export function toTaskResponse(task: TaskRecord, usage: TaskUsageRecord | null = null) {
  return {
    id: task.id,
    projectId: task.projectId,
    mode: task.mode,
    status: task.status,
    prompt: task.prompt,
    summary: task.summary,
    error: task.errorCode === null ? null : { code: task.errorCode, message: task.errorMessage },
    usage: toUsageResponse(usage),
    queuedAt: task.queuedAt?.toISOString() ?? null,
    startedAt: task.startedAt?.toISOString() ?? null,
    completedAt: task.completedAt?.toISOString() ?? null,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}

export function toMessageResponse(message: MessageRecord) {
  return {
    id: message.id,
    taskId: message.taskId,
    seq: message.seq,
    role: message.role,
    content: message.content,
    toolCalls: message.toolCalls,
    toolCallId: message.toolCallId,
    provider: message.provider,
    model: message.model,
    inputTokens: message.inputTokens,
    outputTokens: message.outputTokens,
    createdAt: message.createdAt.toISOString(),
  };
}

export function toTaskEvent(event: TaskEventRecord): TaskEvent {
  return {
    id: event.id,
    taskId: event.taskId,
    seq: event.seq,
    type: event.type,
    payload: event.payload,
    createdAt: event.createdAt.toISOString(),
  };
}
