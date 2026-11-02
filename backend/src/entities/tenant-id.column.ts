import { Column } from 'typeorm';

/**
 * tenant_id is filled by the DATABASE (DEFAULT current_tenant_id()) from the transaction's
 * tenant context, so application code can never insert a row into the wrong tenant.
 * Other members: use this decorator on every new tenant-owned entity.
 */
export const TenantIdColumn = () =>
  Column({ type: 'uuid', name: 'tenant_id', default: () => 'current_tenant_id()', insert: false, update: false });
