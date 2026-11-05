import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators';
import { UpdateTenantDto } from './tenants.dto';
import { TenantsService } from './tenants.service';

@ApiTags('Organization')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('tenant')
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

  @Get()
  @ApiOperation({ summary: 'Get the current organization (tenant)' })
  get() {
    return this.tenants.getCurrent();
  }

  @Patch()
  @RequirePermissions('tenant:manage')
  @ApiOperation({ summary: 'Update organization name / settings' })
  update(@Body() dto: UpdateTenantDto) {
    return this.tenants.updateCurrent(dto);
  }
}
