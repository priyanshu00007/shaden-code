import type { DataStore, ProjectRecord } from "@devmind/database";
import { HttpError } from "../http-errors.js";
import { uniqueSlug } from "../lib/identifiers.js";

export interface CreateProjectCommand {
  name: string;
  description: string | null;
}

export class ProjectService {
  constructor(private readonly store: DataStore) {}

  async create(userId: string, command: CreateProjectCommand): Promise<ProjectRecord> {
    const organization = await this.store.findPrimaryOrganization(userId);
    if (!organization) {
      throw new HttpError(403, "NO_ORGANIZATION", "Account is not attached to an organization");
    }

    return this.store.createProject({
      organizationId: organization.id,
      name: command.name,
      slug: uniqueSlug(command.name),
      description: command.description,
    });
  }

  async list(userId: string): Promise<ProjectRecord[]> {
    return this.store.listProjectsForUser(userId);
  }

  async get(userId: string, projectId: string): Promise<ProjectRecord> {
    const project = await this.store.findProjectForUser(projectId, userId);
    if (!project) {
      throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found");
    }
    return project;
  }

  async update(
    userId: string,
    projectId: string,
    command: { name?: string; description?: string | null },
  ): Promise<ProjectRecord> {
    const project = await this.get(userId, projectId);
    const updated = await this.store.updateProjectForUser(projectId, userId, {
      name: command.name ?? project.name,
      description: command.description === undefined ? project.description : command.description,
    });

    if (!updated) {
      throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found");
    }
    return updated;
  }

  async delete(userId: string, projectId: string): Promise<void> {
    const deleted = await this.store.deleteProjectForUser(projectId, userId);
    if (!deleted) {
      throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found");
    }
  }
}
