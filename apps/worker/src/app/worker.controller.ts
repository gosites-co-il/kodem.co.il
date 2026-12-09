import { timingSafeEqual } from 'node:crypto';
import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Post,
} from '@nestjs/common';
import { EventProcessorService } from './event-processor.service';

/** Header carrying `WORKER_PROCESS_TOKEN` for the manual trigger. */
const PROCESS_TOKEN_HEADER = 'x-worker-token';

@Controller()
export class WorkerController {
  constructor(private readonly processor: EventProcessorService) {}

  @Get('health')
  health() {
    return { status: 'ok', service: 'kodem-worker' };
  }

  /**
   * Manual trigger for one processing pass. The worker polls on its own, so this
   * is a debugging aid: it stays disabled unless `WORKER_PROCESS_TOKEN` is set,
   * and then requires that token in the `x-worker-token` header.
   */
  @Post('process')
  async triggerProcess(
    @Headers(PROCESS_TOKEN_HEADER) providedToken: string | undefined,
  ) {
    assertProcessToken(providedToken);
    const processed = await this.processor.processPending();
    return { processed };
  }
}

function assertProcessToken(providedToken: string | undefined): void {
  const expectedToken = process.env['WORKER_PROCESS_TOKEN']?.trim();
  if (!expectedToken || !providedToken) {
    throw new ForbiddenException('Manual processing is disabled');
  }
  const expected = Buffer.from(expectedToken);
  const provided = Buffer.from(providedToken);
  if (
    expected.length !== provided.length ||
    !timingSafeEqual(expected, provided)
  ) {
    throw new ForbiddenException('Manual processing is disabled');
  }
}
