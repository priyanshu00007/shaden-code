import { randomUUID } from "node:crypto";
import type { PermissionScope, PolicyCode, RiskClass } from "./policy.js";

export interface AuditRecord {
  id: string;
  at: string;
  taskId: string;
  projectId: string;
  tool: string;
  scopes: readonly PermissionScope[];
  risk: RiskClass;
  decision: PolicyCode;
  ok: boolean;
  errorCode?: string;
}

export interface AuditSink {
  append(record: AuditRecord): Promise<void> | void;
}

export class InMemoryAuditLog implements AuditSink {
  private readonly records: AuditRecord[] = [];

  append(record: AuditRecord): void {
    this.records.push(record);
  }

  list(taskId?: string): readonly AuditRecord[] {
    return taskId === undefined
      ? [...this.records]
      : this.records.filter((record) => record.taskId === taskId);
  }

  static createRecord(input: Omit<AuditRecord, "id" | "at">): AuditRecord {
    return { id: randomUUID(), at: new Date().toISOString(), ...input };
  }
}
