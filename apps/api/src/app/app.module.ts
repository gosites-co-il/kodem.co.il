import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { AuthModule } from './auth/auth.module';
import { PlatformWorkspaceModule } from './platform-workspace/platform-workspace.module';
import { EntryModule } from './entry/entry.module';
import { BillingModule } from './billing/billing.module';
import { CatalogController } from './catalog/catalog.controller';
import { PlatformConfigController } from './platform/platform-config.controller';
import { PublicPricingController } from './pricing/public-pricing.controller';
import { FeatureFlagsController } from './feature-flags/feature-flags.controller';
import { CrmModule } from './crm/crm.module';
import { ConversationsModule } from './conversations/conversations.module';
import { ConnectionsModule } from './connections/connections.module';
import { ChannelsModule } from './channels/channels.module';
import { LegalController } from './legal/legal.controller';
import { AdminModule } from './admin/admin.module';
import { SiteCrawlModule } from './site-crawl/site-crawl.module';

@Module({
  imports: [
    AuthModule,
    PlatformWorkspaceModule,
    EntryModule,
    BillingModule,
    CrmModule,
    ConversationsModule,
    ConnectionsModule,
    ChannelsModule,
    AdminModule,
    SiteCrawlModule,
  ],
  controllers: [
    HealthController,
    CatalogController,
    PlatformConfigController,
    PublicPricingController,
    FeatureFlagsController,
    LegalController,
  ],
})
export class AppModule {}
