import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiOp } from '../../common/swagger';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  @Get()
  @SkipThrottle()
  @ApiOp('Liveness check')
  @ApiOkResponse({ schema: { type: 'object', example: { ok: true, time: '2026-11-13T10:00:00.000Z' } } })
  health(): { ok: true; time: string } {
    return { ok: true, time: new Date().toISOString() };
  }
}
