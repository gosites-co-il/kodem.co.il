import { BadRequestException, Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import type { CrmImportRequest, PlatformContext } from '@kodem/contracts';
import { CrmImportService, InvalidCrmImportError } from '@kodem/modules/crm';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ModuleGuard } from '../auth/guards/module.guard';
import { RequireModule } from '../auth/decorators/require-module.decorator';
import { CurrentContext } from '../auth/decorators/current-context.decorator';

/**
 * CSV import. The browser parses the file and sends the mapped rows in
 * chunks (CRM_IMPORT_CHUNK_SIZE); the file itself is never uploaded or kept.
 */
@Controller('crm/import')
@UseGuards(JwtAuthGuard, ModuleGuard)
@RequireModule('crm')
export class CrmImportController {
  private readonly imports = new CrmImportService();

  @Post()
  @HttpCode(200)
  async import(@CurrentContext() context: PlatformContext, @Body() body: CrmImportRequest) {
    try {
      return await this.imports.import(context.workspace.id, body);
    } catch (error) {
      if (error instanceof InvalidCrmImportError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
