import { Transform } from 'class-transformer';
import { IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateTenantDto {
  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(2) @MaxLength(120) name?: string;
  /** Merged into the existing settings object (per-tenant settings; templates also live here). */
  @IsOptional() @IsObject() settings?: Record<string, unknown>;
}
