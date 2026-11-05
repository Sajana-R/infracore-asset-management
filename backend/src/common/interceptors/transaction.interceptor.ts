import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, from, throwError } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import { requestStorage } from '../request-context';
import { TenantDb } from '../tenant-db.service';

/**
 * Commits the request's tenant transaction after the handler succeeds (before the response
 * is sent) and rolls it back if the handler throws. A failed commit (e.g. a deferred
 * constraint) therefore becomes an error response, never a silent success.
 */
@Injectable()
export class TransactionInterceptor implements NestInterceptor {
  constructor(private readonly tenantDb: TenantDb) {}

  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const store = requestStorage.getStore();
    if (!store?.queryRunner) return next.handle(); // public route: nothing to manage
    return next.handle().pipe(
      mergeMap((value) => from(this.tenantDb.finish(store, true)).pipe(mergeMap(() => [value]))),
      catchError((err) =>
        from(this.tenantDb.finish(store, false)).pipe(mergeMap(() => throwError(() => err))),
      ),
    );
  }
}
