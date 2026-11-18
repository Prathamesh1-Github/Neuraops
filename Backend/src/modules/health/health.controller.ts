import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/auth/access.decorators';
import { ApiOp } from '../../common/swagger';
import { PrismaService } from '../../database/prisma.service';

@ApiTags('Health')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Liveness: the process is up. Never touches the database, so a DB outage does not restart the API. */
  @Get()
  @SkipThrottle()
  @ApiOp('Liveness check')
  @ApiOkResponse({ schema: { type: 'object', example: { ok: true, time: '2026-11-13T10:00:00.000Z' } } })
  health(): { ok: true; time: string } {
    return { ok: true, time: new Date().toISOString() };
  }

  /** Readiness: the API can serve requests (database reachable). Load balancers route traffic on this. */
  @Get('ready')
  @SkipThrottle()
  @ApiOp('Readiness check', 'Answers 503 when the database cannot be reached.')
  @ApiOkResponse({
    schema: { type: 'object', example: { ok: true, database: 'up', time: '2026-11-13T10:00:00.000Z' } },
  })
  @ApiServiceUnavailableResponse({ description: 'Database unreachable' })
  async ready(): Promise<{ ok: true; database: 'up'; time: string }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException({ ok: false, database: 'down', message: 'Database unreachable' });
    }
    return { ok: true, database: 'up', time: new Date().toISOString() };
  }
}
