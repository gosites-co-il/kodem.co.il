import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Put,
  UseGuards,
} from '@nestjs/common';
import { DEFAULT_HANDOFF_MESSAGE, type PlatformContext } from '@kodem/contracts';
import { AgentSettingsRepository } from '@kodem/database';
import {
  AGENT_HANDOFF_MESSAGE_MAX,
  InvalidAgentSettingsError,
  agentAutoReplyAllowed,
  parseAgentSettingsInput,
} from '@kodem/platform/agent';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentContext } from '../auth/decorators/current-context.decorator';

@Controller('workspace/agent/settings')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AgentSettingsController {
  private readonly repository = new AgentSettingsRepository();

  @Get()
  @RequirePermissions('workspace.settings.read')
  async get(@CurrentContext() context: PlatformContext) {
    return this.view(await this.repository.find(context.workspace.id));
  }

  @Put()
  @RequirePermissions('workspace.settings.update')
  async update(@CurrentContext() context: PlatformContext, @Body() body: unknown) {
    const current = await this.repository.find(context.workspace.id);
    try {
      const next = parseAgentSettingsInput(body, current);
      return this.view(await this.repository.save(context.workspace.id, next));
    } catch (err) {
      if (err instanceof InvalidAgentSettingsError) {
        throw new BadRequestException(`הגדרות לא תקינות (הודעת ההעברה עד ${AGENT_HANDOFF_MESSAGE_MAX} תווים)`);
      }
      throw err;
    }
  }

  private view(settings: Awaited<ReturnType<AgentSettingsRepository['find']>>) {
    return {
      settings,
      defaultHandoffMessage: DEFAULT_HANDOFF_MESSAGE,
      /** False when auto-replies are switched off for the whole system. */
      autoReplyAvailable: agentAutoReplyAllowed(),
    };
  }
}
