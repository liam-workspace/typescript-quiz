import type { PgQueryable } from "@liam-workspace/node-postgres"

/** Who made an admin change: the token's subject and the client that signed it. */
export interface AuditActor {
  readonly subject: string
  readonly clientId: string | null
}

export interface AuditEntry {
  action: string
  resourceType: string
  resourceId: string
  metadata?: Record<string, unknown>
}

/**
 * Appends one `admin_audit_log` row through `db`. Pass the transaction client of
 * the change being audited, so the row commits or rolls back WITH the change:
 * a change that cannot be audited does not happen. `clientId` is always put in
 * the metadata so an MCP edit and a web edit can be told apart.
 */
export async function insertAdminAudit(
  db: PgQueryable,
  actor: AuditActor,
  entry: AuditEntry,
): Promise<void> {
  await db.query(
    `INSERT INTO admin_audit_log
       (admin_subject, action, resource_type, resource_id, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [
      actor.subject,
      entry.action,
      entry.resourceType,
      entry.resourceId,
      JSON.stringify({ ...entry.metadata, clientId: actor.clientId }),
    ],
  )
}
