import type { TaskEventType, TaskMode, TaskStatus, ToolCall } from "@devmind/contracts";

export type MembershipRole = "owner" | "admin" | "member";

export interface PublicUser {
  id: string;
  email: string;
  createdAt: Date;
}

export interface UserRecord extends PublicUser {
  passwordHash: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  role: MembershipRole;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface ProjectRecord {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskRecord {
  id: string;
  organizationId: string;
  projectId: string;
  createdById: string;
  prompt: string;
  mode: TaskMode;
  status: TaskStatus;
  idempotencyKey: string | null;
  summary: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  eventSeq: number;
  messageSeq: number;
  queuedAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskEventRecord {
  id: string;
  taskId: string;
  seq: number;
  type: TaskEventType;
  payload: Record<string, unknown>;
  createdAt: Date;
}

export type MessageRole = "system" | "user" | "assistant" | "tool";

export interface MessageRecord {
  id: string;
  taskId: string;
  seq: number;
  role: MessageRole;
  content: string;
  toolCalls: ToolCall[] | null;
  toolCallId: string | null;
  provider: string | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  createdAt: Date;
}

export interface TaskUsageRecord {
  taskId: string;
  inputTokens: number;
  outputTokens: number;
  modelCalls: number;
  updatedAt: Date;
}

export interface AppendMessageInput {
  taskId: string;
  role: MessageRole;
  content: string;
  toolCalls: ToolCall[] | null;
  toolCallId: string | null;
  provider: string | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface CreateAccountInput {
  email: string;
  passwordHash: string;
  organizationName: string;
  organizationSlug: string;
}

export interface CreateProjectInput {
  organizationId: string;
  name: string;
  slug: string;
  description: string | null;
}

export interface UpdateProjectInput {
  name: string;
  description: string | null;
}

export interface CreateTaskInput {
  organizationId: string;
  projectId: string;
  createdById: string;
  prompt: string;
  mode: TaskMode;
  idempotencyKey: string | null;
}

export interface ListTasksFilter {
  projectId: string | null;
  status: TaskStatus | null;
  limit: number;
  cursor: string | null;
}

export interface TaskListPage {
  tasks: TaskRecord[];
  nextCursor: string | null;
}

export interface TaskStatusPatch {
  startedAt?: Date | null;
  completedAt?: Date | null;
  summary?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface UpdateTaskStatusInput {
  taskId: string;
  expectedStatuses: TaskStatus[];
  status: TaskStatus;
  patch?: TaskStatusPatch;
}

/**
 * The single persistence boundary for users, projects and tasks. All
 * tenant-scoped reads take the authenticated user id so authorization cannot
 * be forgotten in a route handler.
 */
export interface DataStore {
  createAccount(
    input: CreateAccountInput,
  ): Promise<{ user: PublicUser; organization: OrganizationSummary }>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(userId: string): Promise<PublicUser | null>;
  listOrganizationsForUser(userId: string): Promise<OrganizationSummary[]>;
  findPrimaryOrganization(userId: string): Promise<OrganizationSummary | null>;

  createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<SessionRecord>;
  findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  deleteSession(sessionId: string): Promise<void>;

  createProject(input: CreateProjectInput): Promise<ProjectRecord>;
  listProjectsForUser(userId: string): Promise<ProjectRecord[]>;
  findProjectForUser(projectId: string, userId: string): Promise<ProjectRecord | null>;
  updateProjectForUser(
    projectId: string,
    userId: string,
    input: UpdateProjectInput,
  ): Promise<ProjectRecord | null>;
  deleteProjectForUser(projectId: string, userId: string): Promise<boolean>;

  createTask(input: CreateTaskInput): Promise<{ task: TaskRecord; event: TaskEventRecord }>;
  findTaskByIdempotencyKey(projectId: string, idempotencyKey: string): Promise<TaskRecord | null>;
  findTaskForUser(taskId: string, userId: string): Promise<TaskRecord | null>;
  findTaskById(taskId: string): Promise<TaskRecord | null>;
  listTasksForUser(userId: string, filter: ListTasksFilter): Promise<TaskListPage>;
  updateTaskStatus(input: UpdateTaskStatusInput): Promise<TaskRecord | null>;
  appendTaskEvent(input: {
    taskId: string;
    type: TaskEventType;
    payload: Record<string, unknown>;
  }): Promise<TaskEventRecord>;
  listTaskEvents(taskId: string, afterSeq: number, limit: number): Promise<TaskEventRecord[]>;

  appendMessage(input: AppendMessageInput): Promise<MessageRecord>;
  listMessages(taskId: string, afterSeq: number, limit: number): Promise<MessageRecord[]>;
  recordTaskUsage(input: {
    taskId: string;
    inputTokens: number;
    outputTokens: number;
    modelCalls: number;
  }): Promise<TaskUsageRecord>;
  findTaskUsage(taskId: string): Promise<TaskUsageRecord | null>;
}
