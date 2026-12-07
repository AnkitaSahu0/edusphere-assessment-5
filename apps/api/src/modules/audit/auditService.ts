import { DbExecutor, getDb } from "../../db/client.js";

export async function recordAuditLog(
  params: {
    actorId?: string | null;
    actorRole?: string;
    action: string;
    resourceType: string;
    resourceId: string;
    requestId?: string;
    details?: Record<string, unknown>;
  },
  executor: DbExecutor = getDb()
): Promise<void> {
  await executor.query(
    `INSERT INTO audit_logs (actor_id, actor_role, action, resource_type, resource_id, request_id, details_json)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      params.actorId ?? null,
      params.actorRole ?? "system",
      params.action,
      params.resourceType,
      params.resourceId,
      params.requestId ?? "",
      JSON.stringify(params.details ?? {}),
    ]
  );
}
