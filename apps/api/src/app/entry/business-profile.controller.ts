import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type { PlatformContext } from '@kodem/contracts';
import {
  BusinessProfileRepository,
  BusinessReportRepository,
} from '@kodem/database';
import { cleanAiModelId, describeAiChat, listAiChatModels } from '@kodem/platform/ai';
import { ConnectionService } from '@kodem/platform/connections';
import {
  BusinessIntelligenceService,
  BusinessProfileChangedError,
  BusinessProfileEditService,
  BusinessProfileNotFoundError,
  BusinessProfileSyncService,
  InvalidBusinessDetailsError,
  WorkspaceSetupService,
  factValue,
  isCrawling,
  recordFromProfile,
  recordFromSetup,
  type BusinessProfileEdit,
} from '@kodem/platform/workspace';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentContext } from '../auth/decorators/current-context.decorator';

const INVALID_DETAILS: Record<InvalidBusinessDetailsError['field'], string> = {
  details: 'הפרטים לא תקינים',
  name: 'שם העסק הוא שדה חובה',
  website: 'כתובת האתר לא תקינה',
};

@Controller('workspace/business')
@UseGuards(JwtAuthGuard)
export class BusinessProfileController {
  private readonly setup = new WorkspaceSetupService();
  private readonly profiles = new BusinessProfileRepository();
  private readonly reports = new BusinessReportRepository();
  private readonly intelligence = new BusinessIntelligenceService();
  private readonly edits = new BusinessProfileEditService();
  private readonly sync = new BusinessProfileSyncService(new ConnectionService());

  @Get()
  async read(@CurrentContext() context: PlatformContext) {
    const state = await this.setup.getState(context.workspace.id);
    const crawling = isCrawling(state.setup);
    const profile = await this.profiles.findByWorkspace(context.workspace.id);
    if (profile) {
      const report = await this.reports.findByWorkspace(context.workspace.id);
      return recordFromProfile(profile, report, crawling);
    }
    return recordFromSetup(state.setup);
  }

  /** The owner edits the details and knowledge the agent answers from. */
  @Put()
  @UseGuards(PermissionsGuard)
  @RequirePermissions('workspace.settings.update')
  async update(@CurrentContext() context: PlatformContext, @Body() body: BusinessProfileEdit | undefined) {
    try {
      const profile = await this.edits.save(context.workspace.id, context.user.id, body ?? {});
      const report = await this.reports.findByWorkspace(context.workspace.id);
      return recordFromProfile(profile, report, false);
    } catch (err) {
      if (err instanceof BusinessProfileNotFoundError) {
        throw new NotFoundException('אין עדיין פרופיל עסק. סיימו קודם את ההרשמה');
      }
      if (err instanceof BusinessProfileChangedError) {
        throw new ConflictException('הפרופיל השתנה בינתיים. טענו אותו מחדש ונסו שוב');
      }
      if (err instanceof InvalidBusinessDetailsError) {
        throw new BadRequestException(INVALID_DETAILS[err.field]);
      }
      throw err;
    }
  }

  @Post('refresh')
  async refresh(@CurrentContext() context: PlatformContext) {
    const view = await this.sync.refresh(context.workspace.id);
    if (!view.profile) {
      const state = await this.setup.getState(context.workspace.id);
      return recordFromSetup(state.setup);
    }
    const report = await this.reports.findByWorkspace(context.workspace.id);
    return recordFromProfile(view.profile, report, false);
  }

  @Get('ai')
  async aiStatus() {
    const status = describeAiChat();
    const models = await listAiChatModels();
    return { ...status, models };
  }

  @Post('try')
  async tryWebsite(
    @CurrentContext() context: PlatformContext,
    @Body() body: { websiteUrl?: string; model?: string },
  ) {
    const websiteUrl = body.websiteUrl?.trim();
    if (!websiteUrl) {
      throw new BadRequestException('websiteUrl is required');
    }
    const model = cleanAiModelId(body.model);
    const provider = describeAiChat();
    const used = {
      ...provider,
      model: model ?? provider.model,
    };
    try {
      const analysis = await this.intelligence.analyze(
        websiteUrl,
        websiteUrl,
        context.workspace.id,
        undefined,
        model,
      );
      return {
        provider: used,
        facts: analysis.discovery.facts.map((fact) => ({
          field: fact.field,
          value: factValue(fact.value),
          source: fact.source,
        })),
        assets: analysis.discovery.assetsProcessed.map((asset) => ({
          type: asset.type,
          url: asset.url,
          status: asset.status,
        })),
        understanding: analysis.report.understanding,
        error: null as string | null,
      };
    } catch {
      return {
        provider: used,
        facts: [],
        assets: [],
        understanding: null,
        error: 'לא הצלחנו לקרוא את האתר או להבין אותו.',
      };
    }
  }
}
