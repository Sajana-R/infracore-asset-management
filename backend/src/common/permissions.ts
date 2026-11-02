/**
 * Permission catalog. A permission code is "<resource>:<action>".
 * Roles (per tenant) are lists of these codes; API keys carry a subset as "scopes".
 * '*' (WILDCARD) grants everything and is held by the built-in Admin role.
 *
 * Other members: add new codes here (e.g. when you add endpoints) and protect routes with
 * @RequirePermissions('your:code').
 */
export const WILDCARD = '*';

export const PERMISSION_CATALOG = [
  { code: 'tenant:manage', description: 'Update organization name and settings' },
  { code: 'user:read', description: 'View users and invitations' },
  { code: 'user:manage', description: 'Create, update, deactivate users; invite users; assign roles' },
  { code: 'role:read', description: 'View roles and the permission catalog' },
  { code: 'role:manage', description: 'Create, update and delete roles' },
  { code: 'apikey:manage', description: 'Create, list and revoke API keys' },
  { code: 'audit:read', description: 'View the audit log' },
  { code: 'location:read', description: 'View locations' },
  { code: 'location:write', description: 'Create, update, move and delete locations' },
  { code: 'assettype:manage', description: 'Create, update and delete asset types and their custom-field schemas' },
  { code: 'asset:read', description: 'View assets' },
  { code: 'asset:write', description: 'Create and update assets, move them, change status' },
  { code: 'asset:delete', description: 'Delete assets' },
  { code: 'reservation:read', description: 'View reservations' },
  { code: 'reservation:create', description: 'Request reservations' },
  { code: 'reservation:approve', description: 'Approve or reject reservations' },
  { code: 'reservation:manage', description: 'Manage any reservation (check-in/out, cancel)' },
  { code: 'maintenance:read', description: 'View maintenance tickets' },
  { code: 'maintenance:create', description: 'Report faults / create tickets' },
  { code: 'maintenance:manage', description: 'Assign, update and resolve tickets' },
  { code: 'report:read', description: 'View and export reports' },
  { code: 'webhook:manage', description: 'Manage webhooks' },
  { code: 'template:manage', description: 'Apply environment templates' },
  { code: 'import:manage', description: 'Bulk import data' },
] as const;

export type PermissionCode = (typeof PERMISSION_CATALOG)[number]['code'];
export const ALL_PERMISSION_CODES: string[] = PERMISSION_CATALOG.map((p) => p.code);

export function isKnownPermission(code: string): boolean {
  return code === WILDCARD || ALL_PERMISSION_CODES.includes(code);
}

/** Roles created for every new organization. Template engine (Member 3) may replace them. */
export const DEFAULT_ROLES: { name: string; description: string; permissions: string[] }[] = [
  { name: 'Admin', description: 'Full access to the organization', permissions: [WILDCARD] },
  {
    name: 'Staff',
    description: 'Browse resources, make reservations, report faults',
    permissions: [
      'location:read', 'asset:read', 'reservation:read', 'reservation:create',
      'maintenance:read', 'maintenance:create',
    ],
  },
  {
    name: 'Technician',
    description: 'Handle maintenance tickets and update asset status',
    permissions: [
      'location:read', 'asset:read', 'asset:write', 'reservation:read',
      'maintenance:read', 'maintenance:create', 'maintenance:manage',
    ],
  },
  {
    name: 'Viewer',
    description: 'Read-only access including reports',
    permissions: ['location:read', 'asset:read', 'reservation:read', 'maintenance:read', 'report:read'],
  },
];

/** Authenticated caller (a user, or an API key acting for the tenant). */
export interface Principal {
  kind: 'user' | 'api_key';
  id: string;
  tenantId: string;
  name: string;
  email?: string;
  roles: string[];
  permissions: ReadonlySet<string>;
}

export function principalHas(p: Principal, code: string): boolean {
  return p.permissions.has(WILDCARD) || p.permissions.has(code);
}
