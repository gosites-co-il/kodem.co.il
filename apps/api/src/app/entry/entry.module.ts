import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EntryController } from './entry.controller';
import { WorkspaceSetupController } from './workspace-setup.controller';
import { WorkspaceOverviewController } from './workspace-overview.controller';
import { AgentSettingsController } from './agent-settings.controller';
import { AgentTryController } from './agent-try.controller';
import { BusinessProfileController } from './business-profile.controller';

@Module({
  imports: [AuthModule],
  controllers: [
    EntryController,
    WorkspaceSetupController,
    WorkspaceOverviewController,
    BusinessProfileController,
    AgentTryController,
    AgentSettingsController,
  ],
})
export class EntryModule {}
