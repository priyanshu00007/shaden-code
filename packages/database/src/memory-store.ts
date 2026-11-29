import { randomUUID } from "node:crypto";
import type { TaskEventType, TaskMode, TaskStatus } from "@devmind/contracts";
import type {
  AppendMessageInput,
  CreateAccountInput,
  CreateProjectInput,
  CreateTaskInput,
  DataStore,
  ListTasksFilter,
  MembershipRole,
  MessageRecord,
  OrganizationSummary,
  ProjectRecord,
  SessionRecord,
  TaskEventRecord,
  TaskListPage,
  TaskRecord,
  TaskUsageRecord,
  UpdateProjectInput,
  UpdateTaskStatusInput,
  UserRecord,
} from "./types.js";

interface OrganizationState {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
}

interface MembershipState {
  organizationId: string;
  userId: string;
  role: MembershipRole;
  createdAt: Date;
}

/** Mirrors the Prisma unique-constraint error shape used by the API. */
class UniqueConstraintError extends Error {
  readonly code = "P2002";

  constructor(message: string) {
    super(message);
    this.name = "UniqueConstraintError";
  }
}

export interface MemoryStore extends DataStore {
  /** Test helper: force a task into a state without going through the API. */
  seedTaskStatus(taskId: string, status: TaskStatus): void;
}

export function createMemoryStore(): MemoryStore {
  const users: UserRecord[] = [];
  const organizations: OrganizationState[] = [];
  const memberships: MembershipState[] = [];
  const sessions: SessionRecord[] = [];
  const projects: ProjectRecord[] = [];
  const tasks: TaskRecord[] = [];
  const events: TaskEventRecord[] = [];
  const messages: MessageRecord[] = [];
  const usage = new Map<string, TaskUsageRecord>();
  const now = () => new Date();

  function organizationFor(userId: string): OrganizationSummary[] {
    return memberships
      .filter((membership) => membership.userId === userId)
      .map((membership) => {
        const organization = organizations.find((item) => item.id === membership.organizationId);
        if (!organization) {
          throw new Error("Membership points at a missing organization");
        }
        return {
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          role: membership.role,
        };
      });
  }

  function accessibleProjectIds(userId: string): Set<string> {
    const organizationIds = new Set(organizationFor(userId).map((org) => org.id));
    return new Set(
      projects
        .filter((project) => organizationIds.has(project.organizationId))
        .map((project) => project.id),
    );
  }

  const cloneTask = (task: TaskRecord): TaskRecord => ({ ...task });
  const cloneProject = (project: ProjectRecord): ProjectRecord => ({ ...project });

  return {
    async createAccount(input: CreateAccountInput) {
      if (users.some((user) => user.email === input.email)) {
        throw new UniqueConstraintError("Email already registered");
      }
      if (organizations.some((org) => org.slug === input.organizationSlug)) {
        throw new UniqueConstraintError("Organization slug already taken");
      }

      const createdAt = now();
      const user: UserRecord = {
        id: randomUUID(),
        email: input.email,
        passwordHash: input.passwordHash,
        createdAt,
      };
      const organization: OrganizationState = {
        id: randomUUID(),
        name: input.organizationName,
        slug: input.organizationSlug,
        createdAt,
      };

      users.push(user);
      organizations.push(organization);
      memberships.push({
        organizationId: organization.id,
        userId: user.id,
        role: "owner",
        createdAt,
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
    },

    async findUserByEmail(email: string) {
      return users.find((user) => user.email === email) ?? null;
    },

    async findUserById(userId: string) {
      const user = users.find((item) => item.id === userId);
      return user ? { id: user.id, email: user.email, createdAt: user.createdAt } : null;
    },

    async listOrganizationsForUser(userId: string) {
      return organizationFor(userId);
    },

    async findPrimaryOrganization(userId: string) {
      return organizationFor(userId)[0] ?? null;
    },

    async createSession(input) {
      const session: SessionRecord = {
        id: randomUUID(),
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
      };
      sessions.push(session);
      return { ...session };
    },

    async findSessionByTokenHash(tokenHash: string) {
      const session = sessions.find((item) => item.tokenHash === tokenHash);
      return session ? { ...session } : null;
    },

    async deleteSession(sessionId: string) {
      const index = sessions.findIndex((session) => session.id === sessionId);
      if (index >= 0) {
        sessions.splice(index, 1);
      }
    },

    async createProject(input: CreateProjectInput) {
      if (
        projects.some(
          (project) =>
            project.organizationId === input.organizationId && project.slug === input.slug,
        )
      ) {
        throw new UniqueConstraintError("Project slug already taken");
      }

      const timestamp = now();
      const project: ProjectRecord = {
        id: randomUUID(),
        organizationId: input.organizationId,
        name: input.name,
        slug: input.slug,
        description: input.description,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      projects.push(project);
      return cloneProject(project);
    },

    async listProjectsForUser(userId: string) {
      const ids = accessibleProjectIds(userId);
      return projects
        .filter((project) => ids.has(project.id))
        .slice()
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(cloneProject);
    },

    async findProjectForUser(projectId: string, userId: string) {
      if (!accessibleProjectIds(userId).has(projectId)) {
        return null;
      }
      const project = projects.find((item) => item.id === projectId);
      return project ? cloneProject(project) : null;
    },

    async updateProjectForUser(projectId: string, userId: string, input: UpdateProjectInput) {
      if (!accessibleProjectIds(userId).has(projectId)) {
        return null;
      }
      const project = projects.find((item) => item.id === projectId);
      if (!project) {
        return null;
      }
      project.name = input.name;
      project.description = input.description;
      project.updatedAt = now();
      return cloneProject(project);
    },

    async deleteProjectForUser(projectId: string, userId: string) {
      if (!accessibleProjectIds(userId).has(projectId)) {
        return false;
      }
      const index = projects.findIndex((item) => item.id === projectId);
      if (index < 0) {
        return false;
      }
      projects.splice(index, 1);
      const taskIds = new Set(
        tasks.filter((task) => task.projectId === projectId).map((task) => task.id),
      );
      for (const taskId of taskIds) {
        const taskIndex = tasks.findIndex((task) => task.id === taskId);
        if (taskIndex >= 0) {
          tasks.splice(taskIndex, 1);
        }
        for (let eventIndex = events.length - 1; eventIndex >= 0; eventIndex -= 1) {
          if (events[eventIndex]?.taskId === taskId) {
            events.splice(eventIndex, 1);
          }
        }
        for (let messageIndex = messages.length - 1; messageIndex >= 0; messageIndex -= 1) {
          if (messages[messageIndex]?.taskId === taskId) {
            messages.splice(messageIndex, 1);
          }
        }
        usage.delete(taskId);
      }
      return true;
    },

    async createTask(input: CreateTaskInput) {
      if (
        input.idempotencyKey !== null &&
        tasks.some(
          (task) =>
            task.projectId === input.projectId && task.idempotencyKey === input.idempotencyKey,
        )
      ) {
        throw new UniqueConstraintError("Task idempotency key already used");
      }

      const timestamp = now();
      const task: TaskRecord = {
        id: randomUUID(),
        organizationId: input.organizationId,
        projectId: input.projectId,
        createdById: input.createdById,
        prompt: input.prompt,
        mode: input.mode,
        status: "queued",
        idempotencyKey: input.idempotencyKey,
        summary: null,
        errorCode: null,
        errorMessage: null,
        eventSeq: 1,
        messageSeq: 0,
        queuedAt: timestamp,
        startedAt: null,
        completedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const event: TaskEventRecord = {
        id: randomUUID(),
        taskId: task.id,
        seq: 1,
        type: "task.created",
        payload: { status: "queued", mode: task.mode, projectId: task.projectId },
        createdAt: timestamp,
      };
      tasks.push(task);
      events.push(event);
      return { task: cloneTask(task), event: { ...event } };
    },

    async findTaskByIdempotencyKey(projectId: string, idempotencyKey: string) {
      const task = tasks.find(
        (item) => item.projectId === projectId && item.idempotencyKey === idempotencyKey,
      );
      return task ? cloneTask(task) : null;
    },

    async findTaskForUser(taskId: string, userId: string) {
      const ids = accessibleProjectIds(userId);
      const task = tasks.find((item) => item.id === taskId && ids.has(item.projectId));
      return task ? cloneTask(task) : null;
    },

    async findTaskById(taskId: string) {
      const task = tasks.find((item) => item.id === taskId);
      return task ? cloneTask(task) : null;
    },

    async listTasksForUser(userId: string, filter: ListTasksFilter): Promise<TaskListPage> {
      const ids = accessibleProjectIds(userId);
      const matching = tasks
        .filter((task) => ids.has(task.projectId))
        .filter((task) => (filter.projectId ? task.projectId === filter.projectId : true))
        .filter((task) => (filter.status ? task.status === filter.status : true))
        .slice()
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));

      const startIndex = filter.cursor
        ? matching.findIndex((task) => task.id === filter.cursor) + 1
        : 0;
      const page = matching.slice(startIndex, startIndex + filter.limit + 1);
      const hasMore = page.length > filter.limit;
      const visible = hasMore ? page.slice(0, filter.limit) : page;

      return {
        tasks: visible.map(cloneTask),
        nextCursor: hasMore ? (visible[visible.length - 1]?.id ?? null) : null,
      };
    },

    async updateTaskStatus(input: UpdateTaskStatusInput) {
      const task = tasks.find((item) => item.id === input.taskId);
      if (!task || !input.expectedStatuses.includes(task.status)) {
        return null;
      }

      task.status = input.status;
      task.updatedAt = now();
      if (input.patch?.startedAt !== undefined) {
        task.startedAt = input.patch.startedAt;
      }
      if (input.patch?.completedAt !== undefined) {
        task.completedAt = input.patch.completedAt;
      }
      if (input.patch?.summary !== undefined) {
        task.summary = input.patch.summary;
      }
      if (input.patch?.errorCode !== undefined) {
        task.errorCode = input.patch.errorCode;
      }
      if (input.patch?.errorMessage !== undefined) {
        task.errorMessage = input.patch.errorMessage;
      }
      return cloneTask(task);
    },

    async appendTaskEvent(input: {
      taskId: string;
      type: TaskEventType;
      payload: Record<string, unknown>;
    }) {
      const task = tasks.find((item) => item.id === input.taskId);
      if (!task) {
        throw new Error(`Task ${input.taskId} not found`);
      }

      const seq =
        events
          .filter((event) => event.taskId === input.taskId)
          .reduce((max, event) => Math.max(max, event.seq), 0) + 1;

      const event: TaskEventRecord = {
        id: randomUUID(),
        taskId: input.taskId,
        seq,
        type: input.type,
        payload: input.payload,
        createdAt: now(),
      };
      events.push(event);
      task.eventSeq = seq;
      return { ...event };
    },

    async listTaskEvents(taskId: string, afterSeq: number, limit: number) {
      return events
        .filter((event) => event.taskId === taskId && event.seq > afterSeq)
        .sort((a, b) => a.seq - b.seq)
        .slice(0, limit)
        .map((event) => ({ ...event }));
    },

    async appendMessage(input: AppendMessageInput) {
      const task = tasks.find((item) => item.id === input.taskId);
      if (!task) {
        throw new Error(`Task ${input.taskId} not found`);
      }

      const seq =
        messages
          .filter((message) => message.taskId === input.taskId)
          .reduce((max, message) => Math.max(max, message.seq), 0) + 1;

      const message: MessageRecord = {
        id: randomUUID(),
        taskId: input.taskId,
        seq,
        role: input.role,
        content: input.content,
        toolCalls: input.toolCalls,
        toolCallId: input.toolCallId,
        provider: input.provider,
        model: input.model,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
        createdAt: now(),
      };
      messages.push(message);
      task.messageSeq = seq;
      return { ...message };
    },

    async listMessages(taskId: string, afterSeq: number, limit: number) {
      return messages
        .filter((message) => message.taskId === taskId && message.seq > afterSeq)
        .sort((a, b) => a.seq - b.seq)
        .slice(0, limit)
        .map((message) => ({ ...message }));
    },

    async recordTaskUsage(input: {
      taskId: string;
      inputTokens: number;
      outputTokens: number;
      modelCalls: number;
    }) {
      const existing = usage.get(input.taskId);
      const next: TaskUsageRecord = {
        taskId: input.taskId,
        inputTokens: (existing?.inputTokens ?? 0) + input.inputTokens,
        outputTokens: (existing?.outputTokens ?? 0) + input.outputTokens,
        modelCalls: (existing?.modelCalls ?? 0) + input.modelCalls,
        updatedAt: now(),
      };
      usage.set(input.taskId, next);
      return { ...next };
    },

    async findTaskUsage(taskId: string) {
      const record = usage.get(taskId);
      return record ? { ...record } : null;
    },

    seedTaskStatus(taskId: string, status: TaskStatus) {
      const task = tasks.find((item) => item.id === taskId);
      if (!task) {
        throw new Error(`Task ${taskId} not found`);
      }
      task.status = status;
    },
  };
}

export type { TaskEventType, TaskMode };
