import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SiteCrawlController } from './site-crawl.controller';

@Module({
  imports: [AuthModule],
  controllers: [SiteCrawlController],
})
export class SiteCrawlModule {}
