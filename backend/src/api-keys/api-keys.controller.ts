import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { CurrentPrincipal, RequirePermissions } from '../common/decorators';
import { Principal } from '../common/permissions';
import { CreateApiKeyDto } from './api-keys.dto';
import { ApiKeysService } from './api-keys.service';

@ApiTags('API Keys')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('api-keys')
export class ApiKeysController {
  constructor(private readonly keys: ApiKeysService) {}

  @Get()
  @RequirePermissions('apikey:manage')
  @ApiOperation({ summary: 'List API keys (prefix only; secrets are never retrievable)' })
  list() {
    return this.keys.list();
  }

  @Post()
  @RequirePermissions('apikey:manage')
  @ApiOperation({
    summary: 'Create a scoped API key',
    description:
      'The response contains the full key exactly once. Send it as the X-API-Key header, or exchange it for a ' +
      'short-lived token via POST /oauth/token (grant_type=client_credentials).',
  })
  create(@Body() dto: CreateApiKeyDto, @CurrentPrincipal() me: Principal) {
    return this.keys.create(dto, me);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('apikey:manage')
  @ApiOperation({ summary: 'Revoke an API key (immediate)' })
  async revoke(@Param('id', ParseUUIDPipe) id: string) {
    await this.keys.revoke(id);
  }
}
