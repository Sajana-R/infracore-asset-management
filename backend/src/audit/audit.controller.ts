import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators';
import { AuditQuery, AuditService } from './audit.service';

@ApiTags('Audit')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('audit:read')
  @ApiOperation({
    summary: 'Query the audit log',
    description:
      'Who changed what and when. Filter by entityTable + entityId to get the change history of one record ' +
      '(e.g. entityTable=assets&entityId=<asset id>). Rows are immutable and tenant-isolated.',
  })
  list(@Query() q: AuditQuery) {
    return this.audit.list(q);
  }
}
