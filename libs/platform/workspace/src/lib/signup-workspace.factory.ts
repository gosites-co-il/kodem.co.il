import { WorkspaceRepository } from '@kodem/database';
import { MemberService } from './member.service';
import { SignupWorkspaceService } from './signup-workspace.service';
import { WorkspaceResolver } from './workspace.resolver';
import { WorkspaceSetupService } from './workspace-setup.service';

/** SignupWorkspaceService wired to the real (Prisma-backed) services. */
export function createSignupWorkspaceService(): SignupWorkspaceService {
  const resolver = new WorkspaceResolver();
  const setup = new WorkspaceSetupService();
  const members = new MemberService();
  const workspaces = new WorkspaceRepository();

  return new SignupWorkspaceService({
    resolveDefault: (user) => resolver.resolveForUser(user),
    claimGuest: (userId, input) => setup.claimGuestWorkspace(userId, input),
    acceptInvite: (token, userId) => members.acceptInvite(token, userId),
    findWorkspace: (workspaceId) => workspaces.findById(workspaceId),
  });
}
