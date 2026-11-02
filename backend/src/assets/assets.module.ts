import { Module } from '@nestjs/common';
import { LocationsModule } from '../locations/locations.module';
import { AssetTypesController } from './asset-types.controller';
import { AssetTypesService } from './asset-types.service';
import { AssetsController } from './assets.controller';
import { AssetsService } from './assets.service';
import { JsonSchemaService } from './json-schema.service';

@Module({
  imports: [LocationsModule],
  controllers: [AssetTypesController, AssetsController],
  providers: [AssetsService, AssetTypesService, JsonSchemaService],
  exports: [AssetsService, AssetTypesService, JsonSchemaService],
})
export class AssetsModule {}
