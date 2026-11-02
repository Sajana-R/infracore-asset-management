import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators';
import { CreateAssetTypeDto, ListAssetTypesQuery, UpdateAssetTypeDto } from './asset-types.dto';
import { AssetTypesService } from './asset-types.service';

@ApiTags('Asset Types')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('asset-types')
export class AssetTypesController {
  constructor(private readonly types: AssetTypesService) {}

  @Get()
  @RequirePermissions('asset:read')
  @ApiOperation({ summary: 'List asset types (each carries the JSON Schema of its custom fields)' })
  list(@Query() q: ListAssetTypesQuery) {
    return this.types.list(q);
  }

  @Get(':id')
  @RequirePermissions('asset:read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.types.get(id);
  }

  @Post()
  @RequirePermissions('assettype:manage')
  @ApiOperation({ summary: 'Create an asset type with an optional custom-field JSON Schema' })
  create(@Body() dto: CreateAssetTypeDto) {
    return this.types.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('assettype:manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAssetTypeDto) {
    return this.types.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('assettype:manage')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.types.remove(id);
  }
}
