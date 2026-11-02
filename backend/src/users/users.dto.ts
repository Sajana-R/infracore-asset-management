import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEmail, IsOptional, IsString, IsUUID, MaxLength, MinLength,
} from 'class-validator';
import { PaginationQuery } from '../common/dto/pagination';

const normalizeEmail = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateUserDto {
  @Transform(normalizeEmail) @IsEmail() @MaxLength(254) email: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) fullName: string;
  /** 10-72 characters (bcrypt limit) */
  @IsString() @MinLength(10) @MaxLength(72) password: string;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(20) @IsUUID('all', { each: true }) roleIds?: string[];
}

export class UpdateUserDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) fullName?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** Replaces the user's role set */
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(20) @IsUUID('all', { each: true }) roleIds?: string[];
}

export class ListUsersQuery extends PaginationQuery {
  /** Matches name or email */
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value)) @IsBoolean() isActive?: boolean;
  @IsOptional() @IsUUID() roleId?: string;
}

export class CreateInvitationDto {
  @Transform(normalizeEmail) @IsEmail() @MaxLength(254) email: string;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(20) @IsUUID('all', { each: true }) roleIds?: string[];
}
