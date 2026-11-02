import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { Public } from './common/decorators';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly ds: DataSource) {}

  @Public()
  @SkipThrottle()
  @Get()
  @ApiOperation({ summary: 'Liveness + database connectivity (used by Docker / CI health checks)' })
  async check() {
    try {
      await this.ds.query('SELECT 1');
      return { status: 'ok', time: new Date().toISOString() };
    } catch {
      throw new ServiceUnavailableException('database unavailable');
    }
  }
}
