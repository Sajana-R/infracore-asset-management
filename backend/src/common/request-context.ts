import { AsyncLocalStorage } from 'node:async_hooks';
import type { QueryRunner } from 'typeorm';
import type { Principal } from './permissions';

/**
 * Per-request mutable store, available anywhere in the call chain via requestStorage.
 * Created by RequestContextMiddleware; filled in by AuthGuard.
 */
export interface RequestStore {
  requestId: string;
  ip?: string;
  userAgent?: string;
  tenantId?: string;
  principal?: Principal;
  /** Open transaction on which `SET LOCAL app.tenant_id = ...` has been applied. */
  queryRunner?: QueryRunner;
  finished?: boolean;
}

export const requestStorage = new AsyncLocalStorage<RequestStore>();
