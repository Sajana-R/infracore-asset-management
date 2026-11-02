import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsDate, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength,
} from 'class-validator';

export class CreateApiKeyDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  /** Permission codes this key may use (subset of what YOU hold), e.g. ["asset:read","reservation:create"] */
  @IsArray() @ArrayMinSize(1) @ArrayUnique() @ArrayMaxSize(50) @IsString({ each: true }) scopes: string[];
  /** Optional expiry (ISO date-time, must be in the future) */
  @IsOptional() @Type(() => Date) @IsDate() expiresAt?: Date;
  /** Requests per minute for this key (default 600) */
  @IsOptional() @IsInt() @Min(1) @Max(100000) rateLimitPerMinute?: number;
}
