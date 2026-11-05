import {
  Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { CurrentPrincipal, RequirePermissions } from '../common/decorators';
import { PaginationQuery } from '../common/dto/pagination';
import { Principal } from '../common/permissions';
import { AssetStatus } from '../entities';
import {
  CreateAssetDto, ListAssetsQuery, MoveAssetDto, SetAssetStatusDto, UpdateAssetDto,
} from './assets.dto';
import { AssetsService } from './assets.service';

@ApiTags('Assets')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('assets')
export class AssetsController {
  constructor(private readonly assets: AssetsService) {}

  @Get()
  @RequirePermissions('asset:read')
  @ApiOperation({
    summary: 'Search assets',
    description:
      'Filter by text, type, location (optionally including sub-locations), status and custom-field containment ' +
      '(`customFields={"os":"Linux"}`). Paginated and sortable.',
  })
  list(@Query() q: ListAssetsQuery) {
    return this.assets.list(q);
  }

  @Get('lookup/:code')
  @RequirePermissions('asset:read')
  @ApiOperation({
    summary: 'Look an asset up by asset tag or id (the value encoded in its QR code)',
    description: 'Returns the asset with its type name and full location path.',
  })
  lookup(@Param('code') code: string) {
    return this.assets.getByIdOrTag(code);
  }

  @Get(':id')
  @RequirePermissions('asset:read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.assets.getByIdOrTag(id);
  }

  @Get(':id/history')
  @RequirePermissions('asset:read')
  @ApiOperation({ summary: 'Change history of an asset (who changed what, when) from the audit trail' })
  history(@Param('id', ParseUUIDPipe) id: string, @Query() q: PaginationQuery) {
    return this.assets.history(id, q.page, q.limit);
  }

  @Post()
  @RequirePermissions('asset:write')
  @ApiOperation({ summary: 'Create an asset (custom fields validated against its type\'s JSON Schema)' })
  create(@Body() dto: CreateAssetDto, @CurrentPrincipal() me: Principal) {
    return this.assets.create(dto, me);
  }

  @Patch(':id')
  @RequirePermissions('asset:write')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAssetDto) {
    return this.assets.update(id, dto);
  }

  @Post(':id/move')
  @HttpCode(200)
  @RequirePermissions('asset:write')
  @ApiOperation({ summary: 'Move an asset to another location (or un-assign with locationId=null)' })
  move(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MoveAssetDto) {
    return this.assets.move(id, dto.locationId ?? null);
  }

  @Post(':id/status')
  @HttpCode(200)
  @RequirePermissions('asset:write')
  @ApiOperation({ summary: 'Change lifecycle status: available | in_use | under_maintenance | retired' })
  setStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetAssetStatusDto) {
    return this.assets.setStatus(id, dto.status as AssetStatus);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('asset:delete')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.assets.remove(id);
  }
}
