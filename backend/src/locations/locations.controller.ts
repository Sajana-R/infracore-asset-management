import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators';
import { CreateLocationDto, ListLocationsQuery, UpdateLocationDto } from './locations.dto';
import { LocationsService } from './locations.service';

@ApiTags('Locations')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('locations')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get()
  @RequirePermissions('location:read')
  @ApiOperation({ summary: 'List locations (flat, paginated; filter by parent, kind, name)' })
  list(@Query() q: ListLocationsQuery) {
    return this.locations.list(q);
  }

  @Get('tree')
  @RequirePermissions('location:read')
  @ApiOperation({ summary: 'Full location hierarchy as a nested tree' })
  tree() {
    return this.locations.tree();
  }

  @Get(':id')
  @RequirePermissions('location:read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.locations.get(id);
  }

  @Get(':id/path')
  @RequirePermissions('location:read')
  @ApiOperation({ summary: 'Breadcrumb: ancestors from the root down to this location' })
  path(@Param('id', ParseUUIDPipe) id: string) {
    return this.locations.path(id);
  }

  @Post()
  @RequirePermissions('location:write')
  create(@Body() dto: CreateLocationDto) {
    return this.locations.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('location:write')
  @ApiOperation({ summary: 'Update or move a location (set parentId to move its whole subtree)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLocationDto) {
    return this.locations.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('location:write')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.locations.remove(id);
  }
}
