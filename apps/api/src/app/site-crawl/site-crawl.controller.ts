import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type { PlatformContext, SiteCrawlEvery, SiteCrawlMode } from '@kodem/contracts';
import { SiteCrawlService } from '@kodem/platform/site-crawl';
import { RateLimitService } from '@kodem/shared/utils';
import { CurrentContext } from '../auth/decorators/current-context.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { toHttpError } from './site-crawl.errors';

const MAX_URLS = 5000;
const MAX_KEY_LENGTH = 100;
const SCHEDULES: readonly SiteCrawlEvery[] = ['off', 'weekly', 'monthly'];

function text(value: unknown, message: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(message);
  return value.trim();
}

function parseStart(body: Record<string, unknown> | undefined): {
  sourceId: string;
  urls: string[];
  mode: SiteCrawlMode;
  idempotencyKey: string;
} {
  const { urls, mode } = body ?? {};
  if (!Array.isArray(urls) || urls.length === 0 || !urls.every((url) => typeof url === 'string')) {
    throw new BadRequestException('צריך לבחור לפחות דף אחד');
  }
  if (urls.length > MAX_URLS) throw new BadRequestException(`אפשר לבחור עד ${MAX_URLS} דפים`);
  if (mode !== 'replace' && mode !== 'merge') throw new BadRequestException('אופן הסריקה לא תקין');
  const idempotencyKey = text(body?.['idempotencyKey'], 'חסר מזהה בקשה');
  if (idempotencyKey.length > MAX_KEY_LENGTH) throw new BadRequestException('מזהה הבקשה ארוך מדי');
  return { sourceId: text(body?.['sourceId'], 'חסר מקור לסריקה'), urls, mode, idempotencyKey };
}

@Controller('workspace/site-crawl')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SiteCrawlController {
  private readonly crawls = new SiteCrawlService();
  private readonly discoveries = new RateLimitService(10, 60 * 60 * 1000);

  @Post('discover')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('workspace.settings.update')
  async discover(@CurrentContext() context: PlatformContext, @Body() body: Record<string, unknown>) {
    const websiteUrl = text(body?.['websiteUrl'], 'צריך להזין כתובת אתר');
    if (!this.discoveries.check(context.workspace.id).allowed) {
      throw new HttpException('חיפשתם דפים הרבה פעמים. נסו שוב בעוד שעה', HttpStatus.TOO_MANY_REQUESTS);
    }
    return this.run(this.crawls.discover(context.workspace.id, websiteUrl));
  }

  @Post('sources')
  @RequirePermissions('workspace.settings.update')
  async addSource(@CurrentContext() context: PlatformContext, @Body() body: Record<string, unknown>) {
    const url = text(body?.['url'], 'צריך להזין כתובת');
    const rightsConfirmed = body?.['rightsConfirmed'] === true;
    return { source: await this.run(this.crawls.addExternal(context.workspace.id, { url, rightsConfirmed })) };
  }

  @Put('sources/:id/schedule')
  @RequirePermissions('workspace.settings.update')
  async setSchedule(
    @CurrentContext() context: PlatformContext,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const every = SCHEDULES.find((known) => known === body?.['every']);
    if (!every) throw new BadRequestException('תדירות הסריקה לא תקינה');
    return { source: await this.run(this.crawls.setSchedule(context.workspace.id, id, every)) };
  }

  @Delete('sources/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('workspace.settings.update')
  async deleteSource(@CurrentContext() context: PlatformContext, @Param('id') id: string): Promise<void> {
    await this.run(this.crawls.deleteSource(context.workspace.id, id));
  }

  @Get('pages')
  @RequirePermissions('workspace.settings.read')
  pages(@CurrentContext() context: PlatformContext) {
    return this.crawls.pages(context.workspace.id);
  }

  @Get('pages/:id')
  @RequirePermissions('workspace.settings.read')
  async page(@CurrentContext() context: PlatformContext, @Param('id') id: string) {
    const page = await this.crawls.page(context.workspace.id, id);
    if (!page) throw new NotFoundException('הדף לא נמצא');
    return { page };
  }

  @Delete('pages/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('workspace.settings.update')
  async deletePage(@CurrentContext() context: PlatformContext, @Param('id') id: string): Promise<void> {
    await this.run(this.crawls.deletePage(context.workspace.id, id));
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @RequirePermissions('workspace.settings.update')
  async start(@CurrentContext() context: PlatformContext, @Body() body: Record<string, unknown>) {
    const input = parseStart(body);
    return { crawl: await this.run(this.crawls.start(context.workspace.id, context.user.id, input)) };
  }

  @Get(':id')
  @RequirePermissions('workspace.settings.read')
  async crawl(@CurrentContext() context: PlatformContext, @Param('id') id: string) {
    return { crawl: await this.run(this.crawls.crawl(context.workspace.id, id)) };
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('workspace.settings.update')
  async cancel(@CurrentContext() context: PlatformContext, @Param('id') id: string) {
    return { crawl: await this.run(this.crawls.cancel(context.workspace.id, id)) };
  }

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('workspace.settings.update')
  async publish(@CurrentContext() context: PlatformContext, @Param('id') id: string) {
    return { crawl: await this.run(this.crawls.approve(context.workspace.id, id)) };
  }

  private async run<T>(work: Promise<T>): Promise<T> {
    try {
      return await work;
    } catch (error) {
      throw toHttpError(error) ?? error;
    }
  }
}
