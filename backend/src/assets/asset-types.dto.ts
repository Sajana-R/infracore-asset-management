import { Transform } from 'class-transformer';
import { IsBoolean, IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PaginationQuery } from '../common/dto/pagination';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateAssetTypeDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) category?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  /**
   * JSON Schema (draft-07) for this type's custom fields, e.g.
   * { "type":"object", "properties": { "capacity": {"type":"integer","minimum":1}, "os": {"type":"string"} }, "required":["capacity"] }
   */
  @IsOptional() @IsObject() fieldSchema?: Record<string, unknown>;
  @IsOptional() @IsBoolean() isReservable?: boolean;
}

export class UpdateAssetTypeDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) category?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsObject() fieldSchema?: Record<string, unknown>;
  @IsOptional() @IsBoolean() isReservable?: boolean;
}

export class ListAssetTypesQuery extends PaginationQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() @MaxLength(80) category?: string;
}
