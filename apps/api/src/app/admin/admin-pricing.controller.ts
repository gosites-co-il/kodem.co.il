import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { PlatformContext } from '@kodem/contracts';
import {
  InvalidPricingPlanError,
  PricingPlanExistsError,
  PricingPlanNotFoundError,
  PricingService,
} from '@kodem/platform/subscription';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentContext } from '../auth/decorators/current-context.decorator';
import { PlatformAdminGuard } from './platform-admin.guard';

/** The price-list editor. Platform admins only; plans are never deleted. */
@Controller('admin/pricing')
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class AdminPricingController {
  private readonly pricing = new PricingService();

  @Get()
  async list() {
    return { plans: await this.pricing.adminList() };
  }

  @Post()
  create(@CurrentContext() context: PlatformContext, @Body() body: unknown) {
    return this.run(() => this.pricing.create(body, context.user.id));
  }

  @Patch(':id')
  update(@CurrentContext() context: PlatformContext, @Param('id') id: string, @Body() body: unknown) {
    return this.run(() => this.pricing.update(id, body, context.user.id));
  }

  private async run<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (err) {
      if (err instanceof PricingPlanNotFoundError) throw new NotFoundException(err.message);
      if (err instanceof PricingPlanExistsError) throw new ConflictException(err.message);
      if (err instanceof InvalidPricingPlanError) throw new BadRequestException(err.message);
      throw err;
    }
  }
}
