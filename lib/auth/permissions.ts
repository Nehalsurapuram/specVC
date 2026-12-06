import type { RoleId } from "@/lib/db/schema"

/**
 * The permission catalog. Seeded into the `permissions` and `role_permissions`
 * tables (lib/db/seed.ts); the server always reads grants from the database,
 * this file is only the source the seed writes from and the type of every id.
 */
export const PERMISSIONS = {
  "dashboard:read": "View dashboards and operational metrics",
  "transactions:read": "View transactions",
  "customers:read": "View customers",
  "customers:write": "Create and edit customers",
  "orders:read": "View orders",
  "orders:update": "Change order status",
  "products:read": "View products",
  "inventory:read": "View inventory levels",
  "inventory:write": "Adjust inventory levels",
  "tasks:read": "View tasks",
  "tasks:create": "Create tasks, including restocking tasks",
  "tasks:update": "Change task status",
  "tickets:read": "View support tickets",
  "tickets:update": "Change support ticket status",
  "reports:read": "View generated reports",
  "reports:generate": "Generate and store reports",
  "data:export": "Export records as CSV",
  "workflows:execute": "Run intent workflows",
  "workflows:read_all": "View every user's workflow executions",
  "audit:read": "View the audit trail",
  "users:read": "View users and their roles",
  "users:manage": "Change user roles and status",
} as const

export type Permission = keyof typeof PERMISSIONS

const READ: Permission[] = [
  "dashboard:read",
  "transactions:read",
  "customers:read",
  "orders:read",
  "products:read",
  "inventory:read",
  "tasks:read",
  "tickets:read",
  "reports:read",
  "workflows:execute",
]

const OPERATE: Permission[] = [
  ...READ,
  "customers:write",
  "orders:update",
  "inventory:write",
  "tasks:create",
  "tasks:update",
  "tickets:update",
  "reports:generate",
  "data:export",
  "workflows:read_all",
  "audit:read",
  "users:read",
]

/** Default grants per role. Admin has everything. */
export const ROLE_GRANTS: Record<RoleId, Permission[]> = {
  admin: Object.keys(PERMISSIONS) as Permission[],
  manager: OPERATE,
  viewer: READ,
}

export const ROLES: { id: RoleId; name: string; rank: number; description: string }[] = [
  { id: "admin", name: "Admin", rank: 3, description: "Manages users and permissions, accesses every module and runs authorized read and write actions." },
  { id: "manager", name: "Manager", rank: 2, description: "Works with business data, generates reports and performs approved operational updates." },
  { id: "viewer", name: "Viewer", rank: 1, description: "Reads data and dashboards and runs read-only workflows. Cannot modify or delete records." },
]

export function isPermission(value: string): value is Permission {
  return Object.hasOwn(PERMISSIONS, value)
}
