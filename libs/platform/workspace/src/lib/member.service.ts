import {
  CreateInviteInput,
  InvitePublicView,
  NotificationContent,
  INVITABLE_ROLES,
  Member,
  RoleName,
  SystemRole,
  UserId,
  WorkspaceId,
  WorkspaceInvite,
} from '@kodem/contracts';
import {
  MemberRepository,
  UserRepository,
  WorkspaceInviteRepository,
  WorkspaceRepository,
} from '@kodem/database';
import {
  generateRawToken,
  hashToken,
  RateLimitService,
} from '@kodem/shared/utils';
import { AuditService } from '@kodem/platform/audit';
import { NotificationService, appLink } from '@kodem/platform/notifications';
import { EntitlementsService } from '@kodem/platform/subscription';
import { UsageService } from '@kodem/platform/usage';
import { WorkspaceService } from './workspace.service';

export interface MemberListItem extends Member {
  email: string;
  name: string;
}

function inviteTtlMs(): number {
  const raw = process.env['INVITE_TOKEN_TTL'];
  if (raw) {
    const n = Number(raw);
    if (!Number.isNaN(n) && n > 0) return n;
  }
  return 7 * 24 * 60 * 60 * 1000;
}

function isInvitableRole(
  role: RoleName,
): role is typeof SystemRole.Admin | typeof SystemRole.Member {
  return (INVITABLE_ROLES as RoleName[]).includes(role);
}

function initialsFromName(value: string): string {
  const parts = value
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function inviteContent(workspaceName: string, url: string): NotificationContent {
  return {
    paragraphs: [`הוזמנת להצטרף לצוות של ${workspaceName} ב־Kodem.`],
    action: { label: 'הצטרפות לצוות', url },
  };
}

export class MemberService {
  private readonly memberRepo = new MemberRepository();
  private readonly inviteRepo = new WorkspaceInviteRepository();
  private readonly workspaceRepo = new WorkspaceRepository();
  private readonly userRepo = new UserRepository();
  private readonly workspaces = new WorkspaceService();
  private readonly notifications = new NotificationService();
  private readonly audit = new AuditService();
  private readonly entitlements = new EntitlementsService();
  private readonly usage = new UsageService();
  private readonly inviteLimiter = new RateLimitService(20, 60 * 60 * 1000);

  async listMembers(workspaceId: WorkspaceId): Promise<MemberListItem[]> {
    const members = await this.memberRepo.listByWorkspace(workspaceId);
    return Promise.all(
      members.map(async (member) => {
        const user = await this.userRepo.findById(member.userId);
        return {
          ...member,
          email: user?.email ?? '',
          name: user?.name ?? '',
        };
      }),
    );
  }

  async inviteMember(
    input: CreateInviteInput,
  ): Promise<{ invite: WorkspaceInvite; rawToken: string }> {
    if (!isInvitableRole(input.role)) {
      throw new Error('Invites may only use admin or member roles');
    }

    const rateKey = `invite:${input.workspaceId}:${input.invitedById}`;
    const limit = this.inviteLimiter.check(rateKey);
    if (!limit.allowed) {
      throw new Error('Too many invites. Try again later.');
    }

    const workspace = await this.workspaceRepo.findById(input.workspaceId);
    if (!workspace) {
      throw new Error('Workspace not found');
    }

    const email = input.email.trim().toLowerCase();
    const existingUser = await this.userRepo.findByEmail(email);
    if (existingUser) {
      const existingMember = await this.memberRepo.findByUserAndWorkspace(
        existingUser.id,
        input.workspaceId,
      );
      if (existingMember) {
        throw new Error('User is already a member of this workspace');
      }
    }

    const [memberCount, pendingCount] = await Promise.all([
      this.memberRepo.countByWorkspace(input.workspaceId),
      this.inviteRepo.countPendingByWorkspace(input.workspaceId),
    ]);
    await this.entitlements.assertLimit(
      input.workspaceId,
      'members',
      memberCount + pendingCount,
    );

    const rawToken = generateRawToken();
    const expiresAt = new Date(Date.now() + inviteTtlMs());
    const invite = await this.inviteRepo.create({
      workspaceId: input.workspaceId,
      email,
      role: input.role,
      tokenHash: hashToken(rawToken),
      invitedById: input.invitedById,
      expiresAt,
    });

    const inviteUrl = appLink(`/invite/${encodeURIComponent(rawToken)}`);
    await this.notifications.notify({
      type: 'workspace.invite',
      to: email,
      subject: `הוזמנת להצטרף אל ${workspace.name} ב־Kodem`,
      workspaceId: input.workspaceId,
      userId: input.invitedById,
      data: {
        workspaceName: workspace.name,
        role: input.role,
        inviteUrl,
      },
      content: inviteContent(workspace.name, inviteUrl),
    });

    await this.audit.record({
      workspaceId: input.workspaceId,
      actorId: input.invitedById,
      targetId: invite.id,
      action: 'workspace.member.invited',
      metadata: { email, role: input.role },
    });

    return { invite, rawToken };
  }

  async resendInvite(
    inviteId: string,
    actorId: UserId,
  ): Promise<{ invite: WorkspaceInvite; rawToken: string }> {
    const invite = await this.inviteRepo.findById(inviteId);
    if (!invite) {
      throw new Error('Invite not found');
    }
    if (invite.status !== 'pending') {
      throw new Error('Invite is no longer pending');
    }

    const rateKey = `invite:${invite.workspaceId}:${actorId}`;
    const limit = this.inviteLimiter.check(rateKey);
    if (!limit.allowed) {
      throw new Error('Too many invites. Try again later.');
    }

    const workspace = await this.workspaceRepo.findById(invite.workspaceId);
    if (!workspace) {
      throw new Error('Workspace not found');
    }

    const rawToken = generateRawToken();
    const expiresAt = new Date(Date.now() + inviteTtlMs());
    const updated = await this.inviteRepo.updateToken(invite.id, {
      tokenHash: hashToken(rawToken),
      expiresAt,
    });

    const inviteUrl = appLink(`/invite/${encodeURIComponent(rawToken)}`);
    await this.notifications.notify({
      type: 'workspace.invite',
      to: invite.email,
      subject: `הוזמנת להצטרף אל ${workspace.name} ב־Kodem`,
      workspaceId: invite.workspaceId,
      userId: actorId,
      data: {
        workspaceName: workspace.name,
        role: invite.role,
        inviteUrl,
      },
      content: inviteContent(workspace.name, inviteUrl),
    });

    return { invite: updated, rawToken };
  }

  async revokeInvite(
    inviteId: string,
    workspaceId: WorkspaceId,
    actorId: UserId,
  ): Promise<WorkspaceInvite> {
    const invite = await this.inviteRepo.findById(inviteId);
    if (!invite || invite.workspaceId !== workspaceId) {
      throw new Error('Invite not found');
    }
    if (invite.status !== 'pending') {
      throw new Error('Invite is no longer pending');
    }

    const revoked = await this.inviteRepo.updateStatus(invite.id, 'revoked');
    await this.audit.record({
      workspaceId,
      actorId,
      targetId: invite.id,
      action: 'workspace.member.invite_revoked',
      metadata: { email: invite.email },
    });
    return revoked;
  }

  async getInvitePublic(rawToken: string): Promise<InvitePublicView> {
    const invite = await this.inviteRepo.findByTokenHash(hashToken(rawToken));
    if (!invite) {
      throw new Error('Invite not found');
    }

    const workspace = await this.workspaceRepo.findById(invite.workspaceId);
    if (!workspace) {
      throw new Error('Invite not found');
    }

    let status = invite.status;
    if (status === 'pending' && invite.expiresAt.getTime() < Date.now()) {
      status = 'expired';
    }

    const [inviter, members] = await Promise.all([
      this.userRepo.findById(invite.invitedById),
      this.listMembers(invite.workspaceId),
    ]);
    const membersPreview = members.slice(0, 4).map((m) => ({
      name: m.name || m.email,
      initials: initialsFromName(m.name || m.email),
    }));

    return {
      id: invite.id,
      workspaceName: workspace.name,
      workspaceSlug: workspace.slug,
      email: invite.email,
      role: invite.role,
      status,
      expiresAt: invite.expiresAt,
      invitedByName: inviter?.name,
      invitedByEmail: inviter?.email,
      memberCount: members.length,
      membersPreview,
    };
  }

  async acceptInvite(
    rawToken: string,
    userId: UserId,
    options?: { switchActive?: boolean },
  ): Promise<Member> {
    const invite = await this.inviteRepo.findByTokenHash(hashToken(rawToken));
    if (!invite) {
      throw new Error('Invite not found');
    }
    if (invite.status !== 'pending') {
      throw new Error('Invite is no longer valid');
    }
    if (invite.expiresAt.getTime() < Date.now()) {
      await this.inviteRepo.updateStatus(invite.id, 'expired');
      throw new Error('Invite has expired');
    }

    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw new Error('User not found');
    }
    if (user.email.toLowerCase() !== invite.email.toLowerCase()) {
      throw new Error('Invite email does not match the signed-in user');
    }

    const existing = await this.memberRepo.findByUserAndWorkspace(
      userId,
      invite.workspaceId,
    );
    if (existing) {
      await this.inviteRepo.markAccepted(invite.id);
      return existing;
    }

    const memberCount = await this.memberRepo.countByWorkspace(
      invite.workspaceId,
    );
    await this.entitlements.assertLimit(
      invite.workspaceId,
      'members',
      memberCount,
    );

    const member = await this.memberRepo.create({
      workspaceId: invite.workspaceId,
      userId,
      role: invite.role,
    });
    await this.inviteRepo.markAccepted(invite.id);

    await this.usage.track({
      workspaceId: invite.workspaceId,
      metric: 'members',
      quantity: 1,
      metadata: { action: 'member.joined' },
    });

    if (options?.switchActive !== false) {
      await this.userRepo.setActiveWorkspace(userId, invite.workspaceId);
    }

    await this.audit.record({
      workspaceId: invite.workspaceId,
      actorId: userId,
      targetId: member.id,
      action: 'workspace.member.joined',
      metadata: { email: user.email, role: invite.role },
    });

    return member;
  }

  async changeRole(
    workspaceId: WorkspaceId,
    targetUserId: UserId,
    newRole: RoleName,
    actorId: UserId,
  ): Promise<Member> {
    if (newRole === SystemRole.Owner) {
      throw new Error('Use transferOwnership to assign the owner role');
    }

    const actor = await this.memberRepo.findByUserAndWorkspace(
      actorId,
      workspaceId,
    );
    if (!actor) {
      throw new Error('Actor is not a member of this workspace');
    }

    const target = await this.memberRepo.findByUserAndWorkspace(
      targetUserId,
      workspaceId,
    );
    if (!target) {
      throw new Error('Member not found');
    }

    if (
      newRole === SystemRole.SuperAdmin &&
      actor.role !== SystemRole.SuperAdmin &&
      actor.role !== SystemRole.Owner
    ) {
      throw new Error('Only owners or super admins can assign super_admin');
    }

    if (target.role === SystemRole.SuperAdmin && actor.role !== SystemRole.SuperAdmin) {
      throw new Error('Only a super admin can change another super admin');
    }

    if (target.role === SystemRole.Owner) {
      const owners = await this.memberRepo.countOwners(workspaceId);
      if (owners <= 1) {
        throw new Error('Cannot demote the last owner');
      }
    }

    const updated = await this.memberRepo.updateRole(
      workspaceId,
      targetUserId,
      newRole,
    );

    await this.audit.record({
      workspaceId,
      actorId,
      targetId: targetUserId,
      action: 'workspace.member.role_changed',
      metadata: { from: target.role, to: newRole },
    });

    return updated;
  }

  async removeMember(
    workspaceId: WorkspaceId,
    targetUserId: UserId,
    actorId: UserId,
  ): Promise<void> {
    const actor = await this.memberRepo.findByUserAndWorkspace(
      actorId,
      workspaceId,
    );
    if (!actor) {
      throw new Error('Actor is not a member of this workspace');
    }

    const target = await this.memberRepo.findByUserAndWorkspace(
      targetUserId,
      workspaceId,
    );
    if (!target) {
      throw new Error('Member not found');
    }

    if (target.role === SystemRole.SuperAdmin && actor.role !== SystemRole.SuperAdmin) {
      throw new Error('Only a super admin can remove another super admin');
    }

    if (target.role === SystemRole.Owner) {
      const owners = await this.memberRepo.countOwners(workspaceId);
      if (owners <= 1) {
        throw new Error('Cannot remove the last owner');
      }
    }

    await this.memberRepo.delete(workspaceId, targetUserId);
    await this.audit.record({
      workspaceId,
      actorId,
      targetId: targetUserId,
      action: 'workspace.member.removed',
    });
  }

  async leaveWorkspace(
    workspaceId: WorkspaceId,
    userId: UserId,
  ): Promise<void> {
    const membership = await this.memberRepo.findByUserAndWorkspace(
      userId,
      workspaceId,
    );
    if (!membership) {
      throw new Error('Not a member of this workspace');
    }

    if (membership.role === SystemRole.Owner) {
      const owners = await this.memberRepo.countOwners(workspaceId);
      if (owners <= 1) {
        throw new Error(
          'Owners must transfer ownership or deactivate the workspace before leaving',
        );
      }
    }

    await this.memberRepo.delete(workspaceId, userId);
    await this.audit.record({
      workspaceId,
      actorId: userId,
      targetId: userId,
      action: 'workspace.left',
    });
  }

  async transferOwnership(
    workspaceId: WorkspaceId,
    fromUserId: UserId,
    toUserId: UserId,
  ): Promise<void> {
    const from = await this.memberRepo.findByUserAndWorkspace(
      fromUserId,
      workspaceId,
    );
    if (!from || from.role !== SystemRole.Owner) {
      throw new Error('Only the current owner can transfer ownership');
    }

    const to = await this.memberRepo.findByUserAndWorkspace(
      toUserId,
      workspaceId,
    );
    if (!to) {
      throw new Error('Target user is not a member of this workspace');
    }

    await this.memberRepo.updateRole(workspaceId, toUserId, SystemRole.Owner);
    await this.memberRepo.updateRole(workspaceId, fromUserId, SystemRole.Admin);
    await this.workspaceRepo.updateOwner(workspaceId, toUserId);

    await this.audit.record({
      workspaceId,
      actorId: fromUserId,
      targetId: toUserId,
      action: 'workspace.owner.transferred',
    });
  }

  async deactivateWorkspace(
    workspaceId: WorkspaceId,
    actorId: UserId,
  ): Promise<void> {
    await this.workspaceRepo.updateStatus(workspaceId, 'deactivated');
    await this.audit.record({
      workspaceId,
      actorId,
      action: 'workspace.deactivated',
    });
  }

  /** Owner-only: a super admin viewing the workspace has no owner membership. */
  async deleteWorkspace(
    workspaceId: WorkspaceId,
    actorId: UserId,
  ): Promise<void> {
    const membership = await this.memberRepo.findByUserAndWorkspace(
      actorId,
      workspaceId,
    );
    if (membership?.role !== SystemRole.Owner) {
      throw new Error('רק הבעלים יכולים למחוק את הסביבה');
    }
    await this.workspaces.deleteWorkspace(workspaceId);
  }

  async listPendingInvites(
    workspaceId: WorkspaceId,
  ): Promise<WorkspaceInvite[]> {
    const invites = await this.inviteRepo.listByWorkspace(workspaceId);
    return invites.filter((i) => i.status === 'pending');
  }
}
