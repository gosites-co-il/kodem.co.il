import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { parseTelegramUpdate } from '@kodem/integrations';
import { ConnectionService } from '@kodem/platform/connections';
import { ingestTelegramMessage, telegramSecretMatches } from './telegram-conversation-ingest';

/**
 * Public Telegram webhook (no JWT). Set by ConnectionService.connectTelegramBot:
 * {APP_URL}/api/channels/telegram/:connectionId/webhook with a per-bot secret.
 */
@Controller('channels/telegram')
export class TelegramWebhookController {
  private readonly connections = new ConnectionService();

  @Post(':connectionId/webhook')
  @HttpCode(200)
  async receive(
    @Param('connectionId') connectionId: string,
    @Headers('x-telegram-bot-api-secret-token') secret: string | undefined,
    @Body() body: unknown,
  ) {
    const target = await this.connections.telegramWebhookTarget(connectionId);
    if (!target) throw new NotFoundException();
    if (!telegramSecretMatches(target.webhookSecret, secret)) throw new ForbiddenException();

    const message = parseTelegramUpdate(body);
    if (message) await ingestTelegramMessage(target, message);
    return { ok: true };
  }
}
