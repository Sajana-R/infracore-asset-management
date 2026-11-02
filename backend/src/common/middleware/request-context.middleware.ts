import { Injectable, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { RequestStore, requestStorage } from '../request-context';
import { TenantDb } from '../tenant-db.service';

/**
 * Gateway-level middleware:
 *  - assigns / propagates X-Request-Id (stored in audit rows)
 *  - opens the AsyncLocalStorage scope used by TenantDb
 *  - guarantees the DB connection is released even if a guard rejects the request
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  constructor(private readonly tenantDb: TenantDb) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.headers['x-request-id'];
    const requestId =
      typeof incoming === 'string' && /^[\w.-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', requestId);

    const store: RequestStore = {
      requestId,
      ip: req.ip,
      userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300),
    };
    (req as Request & { store: RequestStore }).store = store;

    const cleanup = () => {
      store.finished = true;
      void this.tenantDb.finish(store, false); // no-op if already committed/released
    };
    res.on('close', cleanup);

    requestStorage.run(store, () => next());
  }
}
