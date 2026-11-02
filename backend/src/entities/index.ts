import { ApiKey } from './api-key.entity';
import { Asset } from './asset.entity';
import { AssetType } from './asset-type.entity';
import { AuditLog } from './audit-log.entity';
import { Invitation } from './invitation.entity';
import { Location } from './location.entity';
import { MaintenanceTicket } from './maintenance-ticket.entity';
import { RefreshToken } from './refresh-token.entity';
import { Reservation } from './reservation.entity';
import { Role } from './role.entity';
import { Tenant } from './tenant.entity';
import { User } from './user.entity';
import { UserRole } from './user-role.entity';

export * from './api-key.entity';
export * from './asset.entity';
export * from './asset-type.entity';
export * from './audit-log.entity';
export * from './invitation.entity';
export * from './location.entity';
export * from './maintenance-ticket.entity';
export * from './refresh-token.entity';
export * from './reservation.entity';
export * from './role.entity';
export * from './tenant.entity';
export * from './tenant-id.column';
export * from './user.entity';
export * from './user-role.entity';

/** Register new entities here so TypeORM knows about them. */
export const ALL_ENTITIES = [
  Tenant, User, Role, UserRole, Invitation, RefreshToken, ApiKey,
  Location, AssetType, Asset, Reservation, MaintenanceTicket, AuditLog,
];
