import { Injectable, InternalServerErrorException, Logger, OnModuleInit } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { RequestStore, requestStorage } from './request-context';

export interface TenantContext {
  tenantId: string;
  actorId?: string | null;
  actorType?: 'user' | 'api_key' | 'system';
}

/**
 * TenantDb is the ONLY way application code touches tenant data.
 *
 * Every unit of work runs inside a transaction that first executes
 *    set_config('app.tenant_id', <tenant>, true)         -- transaction-local
 * PostgreSQL Row-Level Security policies then restrict every query in that
 * transaction to the tenant. Because the setting is transaction-local it can never
 * leak to another request that reuses the pooled connection.
 *
 *  - HTTP requests: AuthGuard calls begin(); TransactionInterceptor commits/rolls back.
 *  - Pre-auth flows (login, register, refresh...): wrap the work in run().
 *  - Services read the current EntityManager through the `manager` getter.
 */
@Injectable()
export class TenantDb implements OnModuleInit {
  private readonly logger = new Logger(TenantDb.name);

  constructor(private readonly dataSource: DataSource) {}

  /** Safety check: refuse to run if the API role could bypass RLS. */
  async onModuleInit(): Promise<void> {
    const rows = await this.dataSource.query(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    const role = rows[0];
    if (role?.rolsuper || role?.rolbypassrls) {
      throw new Error(
        'DATABASE_URL role is a superuser / has BYPASSRLS: tenant isolation would NOT be enforced. ' +
          'Run "npm run migrate" and connect as the restricted API role.',
      );
    }
  }

  /** EntityManager of the transaction bound to the current request / run() scope. */
  get manager(): EntityManager {
    const qr = requestStorage.getStore()?.queryRunner;
    if (!qr || qr.isReleased) {
      throw new InternalServerErrorException('No tenant-scoped transaction is active');
    }
    return qr.manager;
  }

  get store(): RequestStore {
    const s = requestStorage.getStore();
    if (!s) throw new InternalServerErrorException('No request context');
    return s;
  }

  /** Start a tenant-scoped transaction on the given store (used by AuthGuard). */
  async begin(store: RequestStore, ctx: TenantContext): Promise<void> {
    if (store.queryRunner) return;
    const qr = this.dataSource.createQueryRunner();
    store.queryRunner = qr; // assigned first so finish() can always release it
    try {
      await qr.connect();
      await qr.startTransaction();
      store.tenantId = ctx.tenantId;
      await this.applySettings(store, ctx);
    } catch (err) {
      await this.finish(store, false);
      throw err;
    }
  }

  /** Change the recorded actor mid-transaction (e.g. once an API key has been identified). */
  async setActor(store: RequestStore, actorId: string | null, actorType: 'user' | 'api_key' | 'system') {
    if (!store.queryRunner || !store.tenantId) return;
    await this.applySettings(store, { tenantId: store.tenantId, actorId, actorType });
  }

  private async applySettings(store: RequestStore, ctx: TenantContext): Promise<void> {
    await store.queryRunner!.query(
      `SELECT set_config('app.tenant_id', $1, true),
              set_config('app.user_id', $2, true),
              set_config('app.actor_type', $3, true),
              set_config('app.request_id', $4, true),
              set_config('app.ip', $5, true)`,
      [ctx.tenantId, ctx.actorId ?? '', ctx.actorType ?? 'system', store.requestId ?? '', store.ip ?? ''],
    );
  }

  /** Commit (or roll back) and always release the connection. Idempotent. */
  async finish(store: RequestStore, commit: boolean): Promise<void> {
    const qr = store.queryRunner;
    if (!qr || qr.isReleased) return;
    try {
      if (qr.isTransactionActive) {
        if (commit) await qr.commitTransaction();
        else await qr.rollbackTransaction();
      }
    } catch (err) {
      this.logger.error(`Transaction ${commit ? 'commit' : 'rollback'} failed: ${(err as Error).message}`);
      if (commit) {
        try { await qr.rollbackTransaction(); } catch { /* ignore */ }
        throw err;
      }
    } finally {
      await qr.release().catch(() => undefined);
    }
  }

  /**
   * Run `work` in its own tenant-scoped transaction, independent of the HTTP request transaction.
   * Use for public endpoints (login / register / refresh / invitation) and background jobs.
   * Inside `work`, services use `manager` exactly as they do during an HTTP request.
   * Commits when `work` resolves, rolls back when it throws.
   */
  async run<T>(ctx: TenantContext, work: () => Promise<T>): Promise<T> {
    const parent = requestStorage.getStore();
    const child: RequestStore = {
      requestId: parent?.requestId ?? 'internal',
      ip: parent?.ip,
      userAgent: parent?.userAgent,
      principal: parent?.principal,
    };
    return requestStorage.run(child, async () => {
      await this.begin(child, ctx);
      try {
        const result = await work();
        await this.finish(child, true);
        return result;
      } catch (err) {
        await this.finish(child, false);
        throw err;
      }
    });
  }
}
