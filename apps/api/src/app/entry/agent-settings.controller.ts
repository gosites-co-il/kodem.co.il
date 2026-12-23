import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Put,
  UseGuards,
} from '@nestjs/common';
import { DEFAULT_HANDOFF_MESSAGE, type PlatformContext } from '@kodem/contracts';
import { AgentActivityRepository, AgentSettingsRepository, PrismaEventStore } from '@kodem/database';
import { EVENT_TYPES, KodemEventBus } from '@kodem/events';
import {
  AGENT_HANDOFF_MESSAGE_MAX,
  AgentNotTriedError,
  InvalidAgentSettingsError,
  agentAutoReplyAllowed,
  parseAgentSettingsInput,
} from '@kodem/platform/agent';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentContext } from '../auth/decorators/current-context.decorator';

@Controller('workspace/agent')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AgentSettingsController {
  private readonly repository = new AgentSettingsRepository();
  private readonly activity = new AgentActivityRepository();
  private readonly events = new KodemEventBus(new PrismaEventStore());

  /** What the agent did in the last 7 days, for the dashboard. */
  @Get('activity')
  @RequirePermissions('workspace.settings.read')
  async getActivity(@CurrentContext() context: PlatformContext) {
    const [settings, activity] = await Promise.all([
      this.repository.find(context.workspace.id),
      this.activity.summary(context.workspace.id, 7),
    ]);
    return { enabled: settings.enabled && agentAutoReplyAllowed(), activity };
  }

  @Get('settings')
  @RequirePermissions('workspace.settings.read')
  async get(@CurrentContext() context: PlatformContext) {
    return this.view(await this.repository.find(context.workspace.id));
  }

  @Put('settings')
  @RequirePermissions('workspace.settings.update')
  async update(@CurrentContext() context: PlatformContext, @Body() body: unknown) {
    const current = await this.repository.find(context.workspace.id);
    try {
      const next = parseAgentSettingsInput(body, current);
      const saved = await this.repository.save(context.workspace.id, next);
      if (saved.enabled !== current.enabled) {
        await this.events.emit({
          type: saved.enabled ? EVENT_TYPES.AGENT_ENABLED : EVENT_TYPES.AGENT_DISABLED,
          workspaceId: context.workspace.id,
          payload: { by: context.user.id },
        });
      }
      return this.view(saved);
    } catch (err) {
      if (err instanceof AgentNotTriedError) {
        throw new ConflictException('לפני שמפעילים, נסו את הסוכן ושלחו לו הודעה אחת לפחות');
      }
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
