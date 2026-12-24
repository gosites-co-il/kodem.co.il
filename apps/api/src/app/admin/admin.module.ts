import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminBusinessProfileController } from './admin-business-profile.controller';
import { AdminBusinessProfileService } from './admin-business-profile.service';
import { AdminController } from './admin.controller';
import { AdminPricingController } from './admin-pricing.controller';
import { AdminService } from './admin.service';
import { PlatformAdminGuard } from './platform-admin.guard';

@Module({
  imports: [AuthModule],
  controllers: [AdminController, AdminBusinessProfileController, AdminPricingController],
  providers: [AdminService, AdminBusinessProfileService, PlatformAdminGuard],
})
export class AdminModule {}
