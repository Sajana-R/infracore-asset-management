import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsObject, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { PaginationQuery } from '../common/dto/pagination';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const toBool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export class CreateLocationDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) name: string;
  /** Parent location; omit for a top-level location (e.g. a campus or site) */
  @IsOptional() @IsUUID() parentId?: string;
  /** Free-text level label, e.g. "Campus", "Building", "Room", "Rack" */
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) kind?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) code?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  /** Free-form attributes, e.g. { "capacity": 120, "floor": 2 } */
  @IsOptional() @IsObject() attributes?: Record<string, unknown>;
  @IsOptional() @IsBoolean() isReservable?: boolean;
}

export class UpdateLocationDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) name?: string;
  /** Moves the location (and its whole subtree). Send null to make it top-level. */
  @IsOptional() @IsUUID() parentId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) kind?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) code?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsObject() attributes?: Record<string, unknown>;
  @IsOptional() @IsBoolean() isReservable?: boolean;
}

export class ListLocationsQuery extends PaginationQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  /** Direct children of this location */
  @IsOptional() @IsUUID() parentId?: string;
  /** Only top-level locations */
  @IsOptional() @Transform(toBool) @IsBoolean() rootOnly?: boolean;
  @IsOptional() @IsString() @MaxLength(60) kind?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isReservable?: boolean;
}
