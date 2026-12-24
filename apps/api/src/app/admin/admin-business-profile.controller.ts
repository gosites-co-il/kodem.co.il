import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type { PlatformContext, WorkspaceId } from '@kodem/contracts';
import { BillingRecordNotFoundError } from '@kodem/platform/billing';
import { CurrentContext } from '../auth/decorators/current-context.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AdminBusinessProfileService } from './admin-business-profile.service';
import { PlatformAdminGuard } from './platform-admin.guard';

/** One customer business for the platform team. Platform admins only. */
@Controller('admin/workspaces/:id')
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class AdminBusinessProfileController {
  constructor(private readonly profiles: AdminBusinessProfileService) {}

  @Get('profile')
  get(@Param('id') id: string) {
    return this.run(() => this.profiles.get(id as WorkspaceId));
  }

  @Post('billing')
  create(
    @CurrentContext() context: PlatformContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.run(() => this.profiles.createBillingRecord(id as WorkspaceId, body, context.user.id));
  }

  @Put('billing/:recordId')
  update(
    @CurrentContext() context: PlatformContext,
    @Param('id') id: string,
    @Param('recordId') recordId: string,
    @Body() body: unknown,
  ) {
    return this.run(() =>
      this.profiles.updateBillingRecord(id as WorkspaceId, recordId, body, context.user.id),
    );
  }

  @Delete('billing/:recordId')
  remove(
    @CurrentContext() context: PlatformContext,
    @Param('id') id: string,
    @Param('recordId') recordId: string,
  ) {
    return this.run(() => this.profiles.deleteBillingRecord(id as WorkspaceId, recordId, context.user.id));
  }

  private async run<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (err) {
      if (err instanceof BillingRecordNotFoundError) throw new NotFoundException(err.message);
      throw new BadRequestException(err instanceof Error ? err.message : 'הפעולה נכשלה');
    }
  }
}
