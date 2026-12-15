import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  BadRequestException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type {
  ConvertLeadInput,
  CreateLeadInput,
  LeadStatus,
  PlatformContext,
  UpdateLeadInput,
} from '@kodem/contracts';
import {
  InvalidLeadAssigneeError,
  InvalidLeadStageError,
  LeadService,
} from '@kodem/modules/crm';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ModuleGuard } from '../auth/guards/module.guard';
import { RequireModule } from '../auth/decorators/require-module.decorator';
import { CurrentContext } from '../auth/decorators/current-context.decorator';

@Controller('crm/leads')
@UseGuards(JwtAuthGuard, ModuleGuard)
@RequireModule('crm')
export class CrmLeadsController {
  private readonly leads = new LeadService();

  /** ?q=&stage=&source=&assignee=(id|me|none)&sort=(created|updated)&page=&limit= */
  @Get()
  list(@CurrentContext() context: PlatformContext, @Query() query: Record<string, unknown>) {
    const text = (key: string) => (typeof query[key] === 'string' ? (query[key] as string) : undefined);
    return this.leads.search(
      context.workspace.id,
      {
        q: text('q'),
        stage: text('stage'),
        source: text('source'),
        assignee: text('assignee'),
        sort: text('sort') === 'updated' ? 'updated' : 'created',
        page: Number(text('page')) || undefined,
        limit: Number(text('limit')) || undefined,
      },
      context.user.id,
    );
  }

  /** Leads per stage, for the pipeline and for deleting a stage. */
  @Get('stage-counts')
  async stageCounts(@CurrentContext() context: PlatformContext) {
    return { counts: await this.leads.stageCounts(context.workspace.id) };
  }

  @Get(':id')
  async get(
    @CurrentContext() context: PlatformContext,
    @Param('id') id: string,
  ) {
    const lead = await this.leads.get(context.workspace.id, id);
    if (!lead) throw new NotFoundException('Lead not found');
    return { lead };
  }

  @Post()
  async create(
    @CurrentContext() context: PlatformContext,
    @Body() body: CreateLeadInput,
  ) {
    try {
      const lead = await this.leads.create(context.workspace.id, body);
      return { lead };
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Failed to create lead',
      );
    }
  }

  @Patch(':id')
  async update(
    @CurrentContext() context: PlatformContext,
    @Param('id') id: string,
    @Body() body: UpdateLeadInput,
  ) {
    try {
      const lead = await this.leads.update(context.workspace.id, id, body);
      return { lead };
    } catch (error) {
      if (error instanceof InvalidLeadStageError) {
        throw new BadRequestException(error.message);
      }
      if (error instanceof Error && error.message === 'Lead not found') {
        throw new NotFoundException(error.message);
      }
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Failed to update lead',
      );
    }
  }

  @Patch(':id/status')
  async changeStatus(
    @CurrentContext() context: PlatformContext,
    @Param('id') id: string,
    @Body() body: { status: LeadStatus },
  ) {
    if (typeof body?.status !== 'string' || !body.status.trim()) {
      throw new BadRequestException('Invalid lead status');
    }
    try {
      const lead = await this.leads.changeStatus(
        context.workspace.id,
        id,
        body.status,
      );
      return { lead };
    } catch (error) {
      if (error instanceof InvalidLeadStageError) {
        throw new BadRequestException(error.message);
      }
      if (error instanceof Error && error.message === 'Lead not found') {
        throw new NotFoundException(error.message);
      }
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Failed to update status',
      );
    }
  }

  /** Make a team member responsible for the lead; `assigneeId: null` clears it. */
  @Patch(':id/assignee')
  async assign(
    @CurrentContext() context: PlatformContext,
    @Param('id') id: string,
    @Body() body: { assigneeId?: unknown },
  ) {
    const raw = body?.assigneeId;
    const assigneeId: string | null = raw === null ? null : typeof raw === 'string' ? raw.trim() : '';
    if (assigneeId === '') {
      throw new BadRequestException('אחראי לא תקין');
    }
    try {
      const lead = await this.leads.assign(
        context.workspace.id,
        id,
        assigneeId,
        context.user.id,
      );
      return { lead };
    } catch (error) {
      if (error instanceof InvalidLeadAssigneeError) {
        throw new BadRequestException(error.message);
      }
      if (error instanceof Error && error.message === 'Lead not found') {
        throw new NotFoundException(error.message);
      }
      throw error;
    }
  }

  @Post(':id/convert')
  async convert(
    @CurrentContext() context: PlatformContext,
    @Param('id') id: string,
    @Body() body: ConvertLeadInput = {},
  ) {
    try {
      const result = await this.leads.convertToContact(
        context.workspace.id,
        id,
        body ?? {},
      );
      return result;
    } catch (error) {
      if (error instanceof InvalidLeadStageError) {
        throw new BadRequestException(error.message);
      }
      if (error instanceof Error && error.message === 'Lead not found') {
        throw new NotFoundException(error.message);
      }
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Failed to convert lead',
      );
    }
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentContext() context: PlatformContext,
    @Param('id') id: string,
  ) {
    try {
      await this.leads.delete(context.workspace.id, id);
    } catch (error) {
      if (error instanceof InvalidLeadStageError) {
        throw new BadRequestException(error.message);
      }
      if (error instanceof Error && error.message === 'Lead not found') {
        throw new NotFoundException(error.message);
      }
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Failed to delete lead',
      );
    }
  }
}
