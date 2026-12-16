import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminController } from './admin.controller';
import { AdminPricingController } from './admin-pricing.controller';
import { AdminService } from './admin.service';
import { PlatformAdminGuard } from './platform-admin.guard';

@Module({
  imports: [AuthModule],
  controllers: [AdminController, AdminPricingController],
  providers: [AdminService, PlatformAdminGuard],
})
export class AdminModule {}
