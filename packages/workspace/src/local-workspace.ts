import { promises as fs } from "node:fs";
import path from "node:path";

export class WorkspacePathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspacePathError";
  }
}

export interface WorkspaceEntry {
  path: string;
  type: "file" | "directory";
  size: number;
}

export interface SearchHit {
  path: string;
  line: number;
  text: string;
}

export interface Workspace {
  readonly root: string;
  listFiles(relativePath?: string): Promise<WorkspaceEntry[]>;
  readFile(relativePath: string, maxBytes?: number): Promise<string>;
  searchFiles(
    query: string,
    options?: { path?: string; maxResults?: number; maxFiles?: number },
  ): Promise<SearchHit[]>;
  writeFile(relativePath: string, content: string, maxBytes?: number): Promise<void>;
  applyPatch(
    relativePath: string,
    patch: { find: string; replace: string },
    maxBytes?: number,
  ): Promise<void>;
}

function toPosix(value: string): string {
  return value.split(path.sep).join("/");
}

/**
 * Local workspace for trusted development and tests. All paths are confined
 * to a realpath-validated root, including symlinked ancestors. This is not a
 * hostile multi-tenant sandbox; that boundary arrives with Milestone 4.
 */
export class LocalWorkspace implements Workspace {
  readonly root: string;

  private constructor(root: string) {
    this.root = root;
  }

  static async create(root: string): Promise<LocalWorkspace> {
    const absolute = path.resolve(root);
    await fs.mkdir(absolute, { recursive: true });
    return new LocalWorkspace(await fs.realpath(absolute));
  }

  private async resolveSecure(relative: string): Promise<string> {
    if (typeof relative !== "string" || relative.length === 0 || relative.includes("\0")) {
      throw new WorkspacePathError("Invalid workspace path");
    }
    if (path.isAbsolute(relative) || /^[a-zA-Z]:/.test(relative)) {
      throw new WorkspacePathError("Absolute paths are not allowed");
    }

    const normalized = path.normalize(relative);
    if (normalized === ".." || normalized.startsWith(`..${path.sep}`)) {
      throw new WorkspacePathError("Path traversal is not allowed");
    }

    const target = path.resolve(this.root, normalized);
    const relativeToRoot = path.relative(this.root, target);
    if (
      relativeToRoot === ".." ||
      relativeToRoot.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeToRoot)
    ) {
      throw new WorkspacePathError("Path escapes workspace root");
    }

    let cursor = target;
    const missing: string[] = [];
    for (;;) {
      let real: string;
      try {
        real = await fs.realpath(cursor);
      } catch {
        const parent = path.dirname(cursor);
        if (parent === cursor) {
          throw new WorkspacePathError("Path cannot be resolved");
        }
        missing.push(path.basename(cursor));
        cursor = parent;
        continue;
      }

      const realRelative = path.relative(this.root, real);
      if (
        realRelative === ".." ||
        realRelative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(realRelative)
      ) {
        throw new WorkspacePathError("Path escapes workspace root via symlink");
      }
      break;
    }

    let safe = cursor;
    for (let index = missing.length - 1; index >= 0; index -= 1) {
      safe = path.join(safe, missing[index] ?? "");
    }
    return safe;
  }

  async listFiles(relativePath = "."): Promise<WorkspaceEntry[]> {
    const directory = await this.resolveSecure(relativePath);
    const entries = await fs.readdir(directory, { withFileTypes: true });

    return Promise.all(
      entries.slice(0, 200).map(async (entry) => {
        const full = path.join(directory, entry.name);
        const size = entry.isFile() ? (await fs.stat(full)).size : 0;
        return {
          path: toPosix(path.join(relativePath === "." ? "" : relativePath, entry.name)),
          type: entry.isDirectory() ? ("directory" as const) : ("file" as const),
          size,
        };
      }),
    );
  }

  async readFile(relativePath: string, maxBytes = 64_000): Promise<string> {
    const target = await this.resolveSecure(relativePath);
    const stat = await fs.stat(target);
    if (!stat.isFile()) {
      throw new WorkspacePathError("Path is not a file");
    }
    if (stat.size > maxBytes) {
      throw new WorkspacePathError(`File exceeds the ${maxBytes} byte read limit`);
    }
    return fs.readFile(target, "utf8");
  }

  async searchFiles(
    query: string,
    options: { path?: string; maxResults?: number; maxFiles?: number } = {},
  ): Promise<SearchHit[]> {
    if (query.length === 0) {
      throw new WorkspacePathError("Search query must not be empty");
    }

    const maxResults = options.maxResults ?? 50;
    const maxFiles = options.maxFiles ?? 200;
    const start = await this.resolveSecure(options.path ?? ".");
    const hits: SearchHit[] = [];
    let scanned = 0;

    const walk = async (directory: string, depth: number): Promise<void> => {
      if (depth > 5 || hits.length >= maxResults || scanned >= maxFiles) {
        return;
      }

      const entries = await fs.readdir(directory, { withFileTypes: true });
      for (const entry of entries) {
        if (hits.length >= maxResults || scanned >= maxFiles) {
          break;
        }

        const full = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) {
          continue;
        }
        if (entry.isDirectory()) {
          await walk(full, depth + 1);
          continue;
        }
        if (!entry.isFile()) {
          continue;
        }

        scanned += 1;
        let content: string;
        try {
          content = await fs.readFile(full, "utf8");
        } catch {
          continue;
        }

        const lines = content.split(/\r?\n/);
        for (let index = 0; index < lines.length && hits.length < maxResults; index += 1) {
          const line = lines[index] ?? "";
          if (line.includes(query)) {
            hits.push({
              path: toPosix(path.relative(this.root, full)),
              line: index + 1,
              text: line.slice(0, 500),
            });
          }
        }
      }
    };

    await walk(start, 0);
    return hits;
  }

  async writeFile(relativePath: string, content: string, maxBytes = 32_000): Promise<void> {
    if (content.length > maxBytes) {
      throw new WorkspacePathError(`Content exceeds the ${maxBytes} byte write limit`);
    }

    const target = await this.resolveSecure(relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, "utf8");
  }

  async applyPatch(
    relativePath: string,
    patch: { find: string; replace: string },
    maxBytes = 32_000,
  ): Promise<void> {
    if (patch.find.length === 0 || patch.find.length > maxBytes) {
      throw new WorkspacePathError("Patch target must be a non-empty bounded string");
    }
    if (patch.replace.length > maxBytes) {
      throw new WorkspacePathError(`Patch replacement exceeds the ${maxBytes} byte limit`);
    }

    const current = await this.readFile(relativePath, maxBytes);
    const occurrences = current.split(patch.find).length - 1;
    if (occurrences !== 1) {
      throw new WorkspacePathError(`Patch target must occur exactly once (found ${occurrences})`);
    }
    await this.writeFile(relativePath, current.replace(patch.find, patch.replace), maxBytes);
  }
}
