import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Env } from '../config/env';
import { TenantDb } from '../common/tenant-db.service';
import { ALL_ENTITIES } from '../entities';

/** Global: every module can inject TenantDb. Connects as the restricted (RLS-enforced) role. */
@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        type: 'postgres' as const,
        url: config.get('DATABASE_URL', { infer: true }),
        entities: ALL_ENTITIES,
        synchronize: false, // schema is owned by SQL migrations
        migrationsRun: false,
        extra: { max: config.get('DB_POOL_MAX', { infer: true }) },
      }),
    }),
  ],
  providers: [TenantDb],
  exports: [TenantDb],
})
export class DatabaseModule {}
