import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';

interface PgError {
  code?: string;
  constraint?: string;
  detail?: string;
  table?: string;
  column?: string;
}

/**
 * Uniform error envelope:
 *   { statusCode, error, message, requestId, path, timestamp }
 * PostgreSQL integrity errors are translated into meaningful 4xx responses.
 * Internal details of unexpected errors are logged, never returned to the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      message = typeof body === 'string' ? body : ((body as { message?: string | string[] }).message ?? exception.message);
    } else if (exception instanceof QueryFailedError) {
      const pg = (exception as QueryFailedError & { driverError?: PgError }).driverError ?? {};
      ({ status, message } = this.mapPgError(pg));
      if (status >= 500) this.logger.error(`${pg.code}: ${exception.message}`);
    } else {
      this.logger.error((exception as Error)?.stack ?? String(exception));
    }

    res.status(status).json({
      statusCode: status,
      error: HttpStatus[status] ?? 'Error',
      message,
      requestId: res.getHeader('X-Request-Id'),
      path: req.originalUrl?.split('?')[0],
      timestamp: new Date().toISOString(),
    });
  }

  private mapPgError(pg: PgError): { status: number; message: string } {
    switch (pg.code) {
      case '23505':
        return { status: 409, message: `Duplicate value violates unique constraint${pg.constraint ? ` (${pg.constraint})` : ''}` };
      case '23503':
        return { status: 409, message: 'The record references a missing record, or is still referenced by other records' };
      case '23502':
        return { status: 400, message: `A required value is missing${pg.column ? ` (${pg.column})` : ''}` };
      case '23514':
        return { status: 400, message: `Value rejected by database check${pg.constraint ? ` (${pg.constraint})` : ''}` };
      case '23P01':
        return { status: 409, message: 'The requested time slot conflicts with an existing reservation' };
      case '22P02':
      case '22007':
      case '22008':
        return { status: 400, message: 'Malformed value in request' };
      case '40001':
      case '40P01':
        return { status: 409, message: 'The operation conflicted with a concurrent change; please retry' };
      case '42501':
        return { status: 403, message: 'Operation not permitted for this organization' };
      default:
        return { status: 500, message: 'Internal server error' };
    }
  }
}
