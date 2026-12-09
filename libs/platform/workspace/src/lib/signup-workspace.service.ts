import {
  Member,
  SignupIntent,
  User,
  UserId,
  Workspace,
  WorkspaceId,
} from '@kodem/contracts';
import type { ResolvedWorkspace } from './workspace.resolver';

/** Collaborators used to place a brand-new user in a workspace. */
export interface SignupWorkspaceDeps {
  /** Existing behaviour: resolve memberships, creating "<name>'s Workspace" if none. */
  resolveDefault(user: User): Promise<ResolvedWorkspace>;
  claimGuest(
    userId: UserId,
    input: { workspaceId: WorkspaceId; claimSecret: string },
  ): Promise<{ workspace: Workspace; membership: Member }>;
  acceptInvite(token: string, userId: UserId): Promise<Member>;
  findWorkspace(workspaceId: WorkspaceId): Promise<Workspace | null>;
}

export interface SignupWorkspaceResult extends ResolvedWorkspace {
  /** The intent that placed the user, or null when the default workspace was used. */
  appliedIntent: SignupIntent['kind'] | null;
}

/**
 * Decides which single workspace a newly registered user lands in.
 * With a valid guest-claim or invite intent the user joins that workspace and
 * no default workspace is created; if the intent cannot be applied (expired,
 * wrong email, bad secret) we fall back to the default workspace so signup
 * never leaves an account without a workspace.
 */
export class SignupWorkspaceService {
  constructor(private readonly deps: SignupWorkspaceDeps) {}

  async resolveForNewUser(
    user: User,
    intent?: SignupIntent,
  ): Promise<SignupWorkspaceResult> {
    if (intent) {
      try {
        const resolved = await this.applyIntent(user, intent);
        return { ...resolved, appliedIntent: intent.kind };
      } catch (err) {
        console.warn(
          `[SignupWorkspaceService] ${intent.kind} intent not applied for ${user.id}; using default workspace:`,
          err instanceof Error ? err.message : err,
        );
      }
    }

    const resolved = await this.deps.resolveDefault(user);
    return { ...resolved, appliedIntent: null };
  }

  private async applyIntent(
    user: User,
    intent: SignupIntent,
  ): Promise<ResolvedWorkspace> {
    if (intent.kind === 'guest_claim') {
      const { workspace, membership } = await this.deps.claimGuest(user.id, {
        workspaceId: intent.workspaceId,
        claimSecret: intent.claimSecret,
      });
      return { workspace, membership, role: membership.role };
    }

    const membership = await this.deps.acceptInvite(intent.token, user.id);
    const workspace = await this.deps.findWorkspace(membership.workspaceId);
    if (!workspace) {
      throw new Error('Invited workspace not found');
    }
    return { workspace, membership, role: membership.role };
  }
}
