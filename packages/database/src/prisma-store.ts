import { Prisma, type PrismaClient } from "@prisma/client";
import type { TaskEventType, TaskMode, TaskStatus, ToolCall } from "@devmind/contracts";
import type {
  AppendMessageInput,
  CreateAccountInput,
  CreateProjectInput,
  CreateTaskInput,
  DataStore,
  ListTasksFilter,
  MessageRecord,
  OrganizationSummary,
  ProjectRecord,
  PublicUser,
  SessionRecord,
  TaskEventRecord,
  TaskListPage,
  TaskRecord,
  TaskUsageRecord,
  UpdateProjectInput,
  UpdateTaskStatusInput,
  UserRecord,
} from "./types.js";

type TaskRow = {
  id: string;
  organizationId: string;
  projectId: string;
  createdById: string;
  prompt: string;
  mode: string;
  status: string;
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
};

type MessageRow = {
  id: string;
  taskId: string;
  seq: number;
  role: string;
  content: string;
  toolCalls: Prisma.JsonValue;
  toolCallId: string | null;
  provider: string | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  createdAt: Date;
};

function toToolCalls(value: Prisma.JsonValue): ToolCall[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  return value as ToolCall[];
}

function toMessageRecord(row: MessageRow): MessageRecord {
  return {
    id: row.id,
    taskId: row.taskId,
    seq: row.seq,
    role: row.role as MessageRecord["role"],
    content: row.content,
    toolCalls: toToolCalls(row.toolCalls),
    toolCallId: row.toolCallId,
    provider: row.provider,
    model: row.model,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    createdAt: row.createdAt,
  };
}

type TaskEventRow = {
  id: string;
  taskId: string;
  seq: number;
  type: string;
  payload: Prisma.JsonValue;
  createdAt: Date;
};

function toTaskRecord(row: TaskRow): TaskRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    createdById: row.createdById,
    prompt: row.prompt,
    mode: row.mode as TaskMode,
    status: row.status as TaskStatus,
    idempotencyKey: row.idempotencyKey,
    summary: row.summary,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    eventSeq: row.eventSeq,
    messageSeq: row.messageSeq,
    queuedAt: row.queuedAt,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toJsonPayload(value: Prisma.JsonValue): Record<string, unknown> {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function toTaskEventRecord(row: TaskEventRow): TaskEventRecord {
  return {
    id: row.id,
    taskId: row.taskId,
    seq: row.seq,
    type: row.type as TaskEventType,
    payload: toJsonPayload(row.payload),
    createdAt: row.createdAt,
  };
}

function toProjectRecord(row: {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}): ProjectRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    slug: row.slug,
    description: row.description,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Tenant-scoped filter: a project the user can reach through a membership. */
function projectAccessWhere(userId: string): Prisma.ProjectWhereInput {
  return {
    organization: {
      memberships: { some: { userId } },
    },
  };
}

export class PrismaStore implements DataStore {
  constructor(private readonly prisma: PrismaClient) {}

  async createAccount(
    input: CreateAccountInput,
  ): Promise<{ user: PublicUser; organization: OrganizationSummary }> {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: input.email, passwordHash: input.passwordHash },
      });
      const organization = await tx.organization.create({
        data: { name: input.organizationName, slug: input.organizationSlug },
      });
      await tx.membership.create({
        data: { organizationId: organization.id, userId: user.id, role: "owner" },
      });

      return {
        user: { id: user.id, email: user.email, createdAt: user.createdAt },
        organization: {
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          role: "owner" as const,
        },
      };
    });
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      return null;
    }
    return {
      id: user.id,
      email: user.email,
      passwordHash: user.passwordHash,
      createdAt: user.createdAt,
    };
  }

  async findUserById(userId: string): Promise<PublicUser | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return null;
    }
    return { id: user.id, email: user.email, createdAt: user.createdAt };
  }

  async listOrganizationsForUser(userId: string): Promise<OrganizationSummary[]> {
    const memberships = await this.prisma.membership.findMany({
      where: { userId },
      include: { organization: true },
      orderBy: { createdAt: "asc" },
    });

    return memberships.map((membership) => ({
      id: membership.organization.id,
      name: membership.organization.name,
      slug: membership.organization.slug,
      role: membership.role,
    }));
  }

  async findPrimaryOrganization(userId: string): Promise<OrganizationSummary | null> {
    const organizations = await this.listOrganizationsForUser(userId);
    return organizations[0] ?? null;
  }

  async createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<SessionRecord> {
    const session = await this.prisma.session.create({
      data: {
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
      },
    });

    return {
      id: session.id,
      userId: session.userId,
      tokenHash: session.tokenHash,
      expiresAt: session.expiresAt,
    };
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const session = await this.prisma.session.findUnique({ where: { tokenHash } });
    if (!session) {
      return null;
    }
    return {
      id: session.id,
      userId: session.userId,
      tokenHash: session.tokenHash,
      expiresAt: session.expiresAt,
    };
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { id: sessionId } });
  }

  async createProject(input: CreateProjectInput): Promise<ProjectRecord> {
    const project = await this.prisma.project.create({
      data: {
        organizationId: input.organizationId,
        name: input.name,
        slug: input.slug,
        description: input.description,
      },
    });
    return toProjectRecord(project);
  }

  async listProjectsForUser(userId: string): Promise<ProjectRecord[]> {
    const projects = await this.prisma.project.findMany({
      where: projectAccessWhere(userId),
      orderBy: { createdAt: "desc" },
    });
    return projects.map(toProjectRecord);
  }

  async findProjectForUser(projectId: string, userId: string): Promise<ProjectRecord | null> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectAccessWhere(userId) },
    });
    return project ? toProjectRecord(project) : null;
  }

  async updateProjectForUser(
    projectId: string,
    userId: string,
    input: UpdateProjectInput,
  ): Promise<ProjectRecord | null> {
    const existing = await this.findProjectForUser(projectId, userId);
    if (!existing) {
      return null;
    }

    const updated = await this.prisma.project.update({
      where: { id: existing.id },
      data: { name: input.name, description: input.description },
    });
    return toProjectRecord(updated);
  }

  async deleteProjectForUser(projectId: string, userId: string): Promise<boolean> {
    const result = await this.prisma.project.deleteMany({
      where: { id: projectId, ...projectAccessWhere(userId) },
    });
    return result.count > 0;
  }

  async createTask(input: CreateTaskInput): Promise<{ task: TaskRecord; event: TaskEventRecord }> {
    return this.prisma.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: {
          organizationId: input.organizationId,
          projectId: input.projectId,
          createdById: input.createdById,
          prompt: input.prompt,
          mode: input.mode,
          status: "queued",
          idempotencyKey: input.idempotencyKey,
          eventSeq: 1,
          messageSeq: 0,
        },
      });

      const event = await tx.taskEvent.create({
        data: {
          taskId: task.id,
          seq: 1,
          type: "task.created",
          payload: {
            status: "queued",
            mode: task.mode,
            projectId: task.projectId,
          },
        },
      });

      return { task: toTaskRecord(task), event: toTaskEventRecord(event) };
    });
  }

  async findTaskByIdempotencyKey(
    projectId: string,
    idempotencyKey: string,
  ): Promise<TaskRecord | null> {
    const task = await this.prisma.task.findFirst({
      where: { projectId, idempotencyKey },
    });
    return task ? toTaskRecord(task) : null;
  }

  async findTaskForUser(taskId: string, userId: string): Promise<TaskRecord | null> {
    const task = await this.prisma.task.findFirst({
      where: {
        id: taskId,
        project: {
          organization: { memberships: { some: { userId } } },
        },
      },
    });
    return task ? toTaskRecord(task) : null;
  }

  async findTaskById(taskId: string): Promise<TaskRecord | null> {
    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    return task ? toTaskRecord(task) : null;
  }

  async listTasksForUser(userId: string, filter: ListTasksFilter): Promise<TaskListPage> {
    const where: Prisma.TaskWhereInput = {
      project: {
        organization: { memberships: { some: { userId } } },
      },
      ...(filter.projectId ? { projectId: filter.projectId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    };

    const rows = await this.prisma.task.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: filter.limit + 1,
      ...(filter.cursor ? { cursor: { id: filter.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > filter.limit;
    const page = hasMore ? rows.slice(0, filter.limit) : rows;

    return {
      tasks: page.map(toTaskRecord),
      nextCursor: hasMore && page.length > 0 ? (page[page.length - 1]?.id ?? null) : null,
    };
  }

  async updateTaskStatus(input: UpdateTaskStatusInput): Promise<TaskRecord | null> {
    const data: Prisma.TaskUpdateManyMutationInput = { status: input.status };
    const patch = input.patch;

    if (patch?.startedAt !== undefined) {
      data.startedAt = patch.startedAt;
    }
    if (patch?.completedAt !== undefined) {
      data.completedAt = patch.completedAt;
    }
    if (patch?.summary !== undefined) {
      data.summary = patch.summary;
    }
    if (patch?.errorCode !== undefined) {
      data.errorCode = patch.errorCode;
    }
    if (patch?.errorMessage !== undefined) {
      data.errorMessage = patch.errorMessage;
    }

    return this.prisma.$transaction(async (tx) => {
      const result = await tx.task.updateMany({
        where: { id: input.taskId, status: { in: input.expectedStatuses } },
        data,
      });

      if (result.count === 0) {
        return null;
      }

      const task = await tx.task.findUniqueOrThrow({ where: { id: input.taskId } });
      return toTaskRecord(task);
    });
  }

  async appendTaskEvent(input: {
    taskId: string;
    type: TaskEventType;
    payload: Record<string, unknown>;
  }): Promise<TaskEventRecord> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.task.update({
        where: { id: input.taskId },
        data: { eventSeq: { increment: 1 } },
        select: { eventSeq: true },
      });

      const event = await tx.taskEvent.create({
        data: {
          taskId: input.taskId,
          seq: updated.eventSeq,
          type: input.type,
          payload: input.payload as Prisma.InputJsonValue,
        },
      });

      return toTaskEventRecord(event);
    });
  }

  async listTaskEvents(
    taskId: string,
    afterSeq: number,
    limit: number,
  ): Promise<TaskEventRecord[]> {
    const events = await this.prisma.taskEvent.findMany({
      where: { taskId, seq: { gt: afterSeq } },
      orderBy: { seq: "asc" },
      take: limit,
    });
    return events.map(toTaskEventRecord);
  }

  async appendMessage(input: AppendMessageInput): Promise<MessageRecord> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.task.update({
        where: { id: input.taskId },
        data: { messageSeq: { increment: 1 } },
        select: { messageSeq: true },
      });

      const message = await tx.message.create({
        data: {
          taskId: input.taskId,
          seq: updated.messageSeq,
          role: input.role,
          content: input.content,
          toolCalls:
            input.toolCalls === null
              ? Prisma.DbNull
              : (input.toolCalls as unknown as Prisma.InputJsonValue),
          toolCallId: input.toolCallId,
          provider: input.provider,
          model: input.model,
          inputTokens: input.inputTokens,
          outputTokens: input.outputTokens,
        },
      });

      return toMessageRecord(message);
    });
  }

  async listMessages(taskId: string, afterSeq: number, limit: number): Promise<MessageRecord[]> {
    const messages = await this.prisma.message.findMany({
      where: { taskId, seq: { gt: afterSeq } },
      orderBy: { seq: "asc" },
      take: limit,
    });
    return messages.map(toMessageRecord);
  }

  async recordTaskUsage(input: {
    taskId: string;
    inputTokens: number;
    outputTokens: number;
    modelCalls: number;
  }): Promise<TaskUsageRecord> {
    const usage = await this.prisma.taskUsage.upsert({
      where: { taskId: input.taskId },
      create: {
        taskId: input.taskId,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
        modelCalls: input.modelCalls,
      },
      update: {
        inputTokens: { increment: input.inputTokens },
        outputTokens: { increment: input.outputTokens },
        modelCalls: { increment: input.modelCalls },
      },
    });

    return {
      taskId: usage.taskId,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      modelCalls: usage.modelCalls,
      updatedAt: usage.updatedAt,
    };
  }

  async findTaskUsage(taskId: string): Promise<TaskUsageRecord | null> {
    const usage = await this.prisma.taskUsage.findUnique({ where: { taskId } });
    if (!usage) {
      return null;
    }
    return {
      taskId: usage.taskId,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      modelCalls: usage.modelCalls,
      updatedAt: usage.updatedAt,
    };
  }
}
