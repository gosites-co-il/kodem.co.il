import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { PlatformContext } from '@kodem/contracts';
import {
  AgentNotReadyError,
  AgentTryRateLimitError,
  AgentTryService,
  InvalidAgentMessageError,
} from '@kodem/platform/workspace';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentContext } from '../auth/decorators/current-context.decorator';

@Controller('workspace/agent')
@UseGuards(JwtAuthGuard)
export class AgentTryController {
  private readonly agent = new AgentTryService();

  /** The owner chats with their agent as a customer would. Only the fact that they tried is saved. */
  @Post('try')
  @HttpCode(HttpStatus.OK)
  async tryAgent(
    @CurrentContext() context: PlatformContext,
    @Body() body: { message?: unknown; history?: unknown },
  ) {
    try {
      return await this.agent.reply(context.workspace.id, body ?? {});
    } catch (err) {
      if (err instanceof InvalidAgentMessageError) {
        throw new BadRequestException('נא לכתוב הודעה (עד 1000 תווים)');
      }
      if (err instanceof AgentNotReadyError) {
        throw new ConflictException('הסוכן יהיה זמין אחרי שתאשרו את נתוני העסק');
      }
      if (err instanceof AgentTryRateLimitError) {
        throw new HttpException('שלחתם הרבה הודעות. נסו שוב בעוד כמה דקות', HttpStatus.TOO_MANY_REQUESTS);
      }
      throw err;
    }
  }
}
