import { Controller, Get, Header } from '@nestjs/common';
import { PricingService } from '@kodem/platform/subscription';

/**
 * The price list for the marketing site and anyone else. No sign-in; only
 * active public plans, without internal fields (modules, PayPal ids).
 */
@Controller('public/pricing')
export class PublicPricingController {
  private readonly pricing = new PricingService();

  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  async list() {
    return { plans: await this.pricing.publicPlans() };
  }
}
