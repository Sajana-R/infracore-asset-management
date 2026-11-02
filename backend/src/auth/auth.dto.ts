import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const normalizeEmail = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

export class RegisterOrganizationDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(120) organizationName: string;
  /** URL-safe organization identifier used at login (3-40 chars: a-z, 0-9, hyphen). Generated from the name if omitted. */
  @IsOptional() @Transform(lower) @Matches(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, { message: 'slug must be 3-40 chars of a-z, 0-9 or "-" and cannot start/end with "-"' })
  slug?: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) adminName: string;
  @Transform(normalizeEmail) @IsEmail() @MaxLength(254) adminEmail: string;
  @IsString() @MinLength(10) @MaxLength(72) password: string;
}

export class LoginDto {
  /** Organization slug */
  @Transform(lower) @IsString() @MinLength(3) @MaxLength(40) tenant: string;
  @Transform(normalizeEmail) @IsEmail() @MaxLength(254) email: string;
  @IsString() @MinLength(1) @MaxLength(72) password: string;
}

export class RefreshDto {
  @IsString() @MaxLength(2000) refreshToken: string;
}

export class AcceptInvitationDto {
  @IsString() @MaxLength(300) token: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) fullName: string;
  @IsString() @MinLength(10) @MaxLength(72) password: string;
}

export class ChangePasswordDto {
  @IsString() @MaxLength(72) currentPassword: string;
  @IsString() @MinLength(10) @MaxLength(72) newPassword: string;
}

/** RFC 6749 token request (JSON or application/x-www-form-urlencoded). */
export class OAuthTokenDto {
  @IsIn(['password', 'refresh_token', 'client_credentials']) grant_type: string;
  /** password grant: user email */
  @IsOptional() @Transform(normalizeEmail) @IsString() @MaxLength(254) username?: string;
  @IsOptional() @IsString() @MaxLength(72) password?: string;
  /** password grant: organization slug (also accepted as client_id) */
  @IsOptional() @Transform(lower) @IsString() @MaxLength(40) tenant?: string;
  @IsOptional() @Transform(lower) @IsString() @MaxLength(120) client_id?: string;
  /** client_credentials grant: the API key (ifk_...) */
  @IsOptional() @IsString() @MaxLength(200) client_secret?: string;
  @IsOptional() @IsString() @MaxLength(2000) refresh_token?: string;
  /** Ignored: tokens carry exactly the scopes of the API key / user's roles */
  @IsOptional() @IsString() @MaxLength(1000) scope?: string;
}
