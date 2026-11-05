import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsObject, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { PaginationQuery } from '../common/dto/pagination';
import { ASSET_STATUSES } from '../entities';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const toBool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export class CreateAssetDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(160) name: string;
  @IsUUID() assetTypeId: string;
  /** Human-readable tag printed on QR labels. Generated (AST-XXXXXX) when omitted. */
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(64) assetTag?: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @IsIn(ASSET_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) serialNumber?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  /** Validated against the asset type's JSON Schema */
  @IsOptional() @IsObject() customFields?: Record<string, unknown>;
}

export class UpdateAssetDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(160) name?: string;
  @IsOptional() @IsUUID() assetTypeId?: string;
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(64) assetTag?: string;
  /** Send null to un-assign the location */
  @IsOptional() @IsUUID() locationId?: string | null;
  @IsOptional() @IsIn(ASSET_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) serialNumber?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  /** Replaces the whole custom-fields object */
  @IsOptional() @IsObject() customFields?: Record<string, unknown>;
}

export class MoveAssetDto {
  /** Target location, or null to un-assign */
  @IsOptional() @IsUUID() locationId?: string | null;
}

export class SetAssetStatusDto {
  @IsIn(ASSET_STATUSES as unknown as string[]) status: string;
}

export class ListAssetsQuery extends PaginationQuery {
  /** Searches name, asset tag and serial number */
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsUUID() assetTypeId?: string;
  @IsOptional() @IsUUID() locationId?: string;
  /** With locationId: also include assets in all sub-locations (default true) */
  @IsOptional() @Transform(toBool) @IsBoolean() includeDescendants?: boolean;
  @IsOptional() @IsIn(ASSET_STATUSES as unknown as string[]) status?: string;
  /** JSON object; assets whose customFields contain it, e.g. {"os":"Linux"} (uses a GIN index) */
  @IsOptional() @IsString() @MaxLength(1000) customFields?: string;
  @IsOptional() @IsIn(['name', 'assetTag', 'status', 'createdAt', 'updatedAt']) sortBy?: string;
  @IsOptional() @IsIn(['asc', 'desc']) order?: 'asc' | 'desc';
}
