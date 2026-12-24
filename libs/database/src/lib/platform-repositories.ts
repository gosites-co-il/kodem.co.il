import {
  User,
  UserId,
  Member,
  MemberId,
  WorkspaceId,
  RoleName,
  PlatformRole,
  SystemRole,
  OAuthAccount,
  OAuthProvider,
  createId,
} from '@kodem/contracts';
import { getPrismaClient } from './client';
import { mapUserRowToDomain } from './mappers/user.mapper';
import { mapMemberRowToDomain } from './mappers/member.mapper';
import { mapOAuthAccountRowToDomain } from './mappers/oauth.mapper';

export class UserRepository {
  private readonly db = getPrismaClient();

  async create(input: {
    email: string;
    name: string;
    passwordHash?: string;
    emailVerifiedAt?: Date | null;
    platformRole?: string | null;
  }): Promise<User> {
    const id = createId<'UserId'>('usr');
    const row = await this.db.user.create({
      data: {
        id,
        email: input.email.toLowerCase(),
        name: input.name,
        passwordHash: input.passwordHash,
        emailVerifiedAt: input.emailVerifiedAt ?? null,
        platformRole: input.platformRole ?? null,
      },
    });
    return mapUserRowToDomain(row);
  }

  async findById(id: UserId): Promise<User | null> {
    const row = await this.db.user.findUnique({ where: { id } });
    return row ? mapUserRowToDomain(row) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const row = await this.db.user.findUnique({
      where: { email: email.toLowerCase() },
    });
    return row ? mapUserRowToDomain(row) : null;
  }

  async findByEmailWithPassword(email: string): Promise<{
    user: User;
    passwordHash: string | null;
  } | null> {
    const row = await this.db.user.findUnique({
      where: { email: email.toLowerCase() },
    });
    if (!row) return null;
    return {
      user: mapUserRowToDomain(row),
      passwordHash: row.passwordHash,
    };
  }

  async setActiveWorkspace(
    userId: UserId,
    workspaceId: WorkspaceId,
  ): Promise<void> {
    await this.db.user.update({
      where: { id: userId },
      data: { activeWorkspaceId: workspaceId },
    });
  }

  async getActiveWorkspaceId(userId: UserId): Promise<WorkspaceId | null> {
    const row = await this.db.user.findUnique({
      where: { id: userId },
      select: { activeWorkspaceId: true },
    });
    return (row?.activeWorkspaceId as WorkspaceId) ?? null;
  }

  async setPasswordHash(userId: UserId, passwordHash: string): Promise<void> {
    await this.db.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
  }

  async setEmailVerifiedAt(
    userId: UserId,
    emailVerifiedAt: Date | null = new Date(),
  ): Promise<User> {
    const row = await this.db.user.update({
      where: { id: userId },
      data: { emailVerifiedAt },
    });
    return mapUserRowToDomain(row);
  }

  async updateEmailVerifiedAt(
    userId: UserId,
    emailVerifiedAt: Date | null,
  ): Promise<User> {
    return this.setEmailVerifiedAt(userId, emailVerifiedAt);
  }

  async update(
    userId: UserId,
    data: {
      email?: string;
      name?: string;
      passwordHash?: string;
      platformRole?: string | null;
      emailVerifiedAt?: Date | null;
      impersonatingWorkspaceId?: string | null;
    },
  ): Promise<User> {
    const row = await this.db.user.update({
      where: { id: userId },
      data: {
        ...(data.email !== undefined
          ? { email: data.email.toLowerCase() }
          : {}),
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.passwordHash !== undefined
          ? { passwordHash: data.passwordHash }
          : {}),
        ...(data.platformRole !== undefined
          ? { platformRole: data.platformRole }
          : {}),
        ...(data.emailVerifiedAt !== undefined
          ? { emailVerifiedAt: data.emailVerifiedAt }
          : {}),
        ...(data.impersonatingWorkspaceId !== undefined
          ? { impersonatingWorkspaceId: data.impersonatingWorkspaceId }
          : {}),
      },
    });
    return mapUserRowToDomain(row);
  }

  async getSessionFlags(userId: UserId): Promise<{
    platformRole: PlatformRole | null;
    impersonatingWorkspaceId: WorkspaceId | null;
  }> {
    const row = await this.db.user.findUnique({
      where: { id: userId },
      select: { platformRole: true, impersonatingWorkspaceId: true },
    });
    return {
      platformRole:
        row?.platformRole === SystemRole.SuperAdmin ? SystemRole.SuperAdmin : null,
      impersonatingWorkspaceId:
        (row?.impersonatingWorkspaceId as WorkspaceId) ?? null,
    };
  }

  async setImpersonatingWorkspace(
    userId: UserId,
    workspaceId: WorkspaceId | null,
  ): Promise<void> {
    await this.db.user.update({
      where: { id: userId },
      data: { impersonatingWorkspaceId: workspaceId },
    });
  }

  async listForAdmin(): Promise<
    Array<{
      user: User;
      membershipCount: number;
      ownedWorkspaceCount: number;
    }>
  > {
    const rows = await this.db.user.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
      include: {
        _count: { select: { members: true, ownedWorkspaces: true } },
      },
    });
    return rows.map((row) => ({
      user: mapUserRowToDomain(row),
      membershipCount: row._count.members,
      ownedWorkspaceCount: row._count.ownedWorkspaces,
    }));
  }
}

export class MemberRepository {
  private readonly db = getPrismaClient();

  async create(input: {
    workspaceId: WorkspaceId;
    userId: UserId;
    role: RoleName;
  }): Promise<Member> {
    const id = createId<'MemberId'>('mem');
    const row = await this.db.member.create({
      data: {
        id,
        workspaceId: input.workspaceId,
        userId: input.userId,
        role: input.role,
      },
    });
    return mapMemberRowToDomain(row);
  }

  async findByUserAndWorkspace(
    userId: UserId,
    workspaceId: WorkspaceId,
  ): Promise<Member | null> {
    const row = await this.db.member.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
    });
    return row ? mapMemberRowToDomain(row) : null;
  }

  async findByUserId(userId: UserId): Promise<Member[]> {
    const rows = await this.db.member.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map(mapMemberRowToDomain);
  }

  async countByUserId(userId: UserId): Promise<number> {
    return this.db.member.count({ where: { userId } });
  }

  async listEmails(workspaceId: WorkspaceId): Promise<string[]> {
    const rows = await this.db.member.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'asc' },
      select: { user: { select: { email: true } } },
    });
    return rows.map((row) => row.user.email);
  }

  async listByWorkspace(workspaceId: WorkspaceId): Promise<Member[]> {
    const rows = await this.db.member.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapMemberRowToDomain);
  }

  async updateRole(
    workspaceId: WorkspaceId,
    userId: UserId,
    role: RoleName,
  ): Promise<Member> {
    const row = await this.db.member.update({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
      data: { role },
    });
    return mapMemberRowToDomain(row);
  }

  async delete(workspaceId: WorkspaceId, userId: UserId): Promise<void> {
    await this.db.member.delete({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
    });
  }

  async countByWorkspace(workspaceId: WorkspaceId): Promise<number> {
    return this.db.member.count({ where: { workspaceId } });
  }

  async countOwners(workspaceId: WorkspaceId): Promise<number> {
    return this.db.member.count({
      where: { workspaceId, role: SystemRole.Owner },
    });
  }
}

export class OAuthAccountRepository {
  private readonly db = getPrismaClient();

  async findByProvider(
    provider: OAuthProvider,
    providerUserId: string,
  ): Promise<OAuthAccount | null> {
    const row = await this.db.oAuthAccount.findUnique({
      where: {
        provider_providerUserId: { provider, providerUserId },
      },
    });
    return row ? mapOAuthAccountRowToDomain(row) : null;
  }

  async findByUserId(userId: UserId): Promise<OAuthAccount[]> {
    const rows = await this.db.oAuthAccount.findMany({
      where: { userId },
    });
    return rows.map(mapOAuthAccountRowToDomain);
  }

  async create(input: {
    provider: OAuthProvider;
    providerUserId: string;
    email: string;
    userId: UserId;
  }): Promise<OAuthAccount> {
    const id = `oauth_${crypto.randomUUID()}`;
    const row = await this.db.oAuthAccount.create({
      data: {
        id,
        provider: input.provider,
        providerUserId: input.providerUserId,
        email: input.email.toLowerCase(),
        userId: input.userId,
      },
    });
    return mapOAuthAccountRowToDomain(row);
  }

  async linkToUser(
    provider: OAuthProvider,
    providerUserId: string,
    userId: UserId,
    email: string,
  ): Promise<OAuthAccount> {
    const existing = await this.findByProvider(provider, providerUserId);
    if (existing) {
      if (existing.userId !== userId) {
        throw new Error(
          `OAuth account ${provider}:${providerUserId} is already linked to another user`,
        );
      }
      return existing;
    }
    return this.create({ provider, providerUserId, email, userId });
  }
}
