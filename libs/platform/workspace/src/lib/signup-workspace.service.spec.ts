import {
  Member,
  RoleName,
  User,
  UserId,
  Workspace,
  WorkspaceId,
} from '@kodem/contracts';
import {
  SignupWorkspaceDeps,
  SignupWorkspaceService,
} from './signup-workspace.service';

/**
 * In-memory stand-in for workspaces + memberships, implementing the same
 * semantics as WorkspaceResolver / claimGuestWorkspace / acceptInvite.
 */
function createWorld() {
  const workspaces = new Map<string, Workspace>();
  const members: Member[] = [];
  const guestSecrets = new Map<string, string>();
  const invites = new Map<
    string,
    { workspaceId: WorkspaceId; email: string; role: RoleName; used: boolean }
  >();
  let seq = 0;
  const now = new Date();

  function addWorkspace(name: string, ownerId: UserId): Workspace {
    const id = `ws_${++seq}` as WorkspaceId;
    const ws = {
      id,
      name,
      slug: id,
      ownerId,
      createdAt: now,
      updatedAt: now,
    } as unknown as Workspace;
    workspaces.set(id, ws);
    return ws;
  }

  function addMember(
    workspaceId: WorkspaceId,
    userId: UserId,
    role: RoleName,
  ): Member {
    const member: Member = {
      id: `mem_${++seq}` as Member['id'],
      workspaceId,
      userId,
      role,
      createdAt: now,
      updatedAt: now,
    };
    members.push(member);
    return member;
  }

  const users = new Map<string, User>();

  const deps: SignupWorkspaceDeps = {
    resolveDefault: jest.fn(async (user: User) => {
      const mine = members.filter((m) => m.userId === user.id);
      if (mine.length > 0) {
        const workspace = workspaces.get(mine[0].workspaceId) as Workspace;
        return { workspace, membership: mine[0], role: mine[0].role };
      }
      const workspace = addWorkspace(`${user.name}'s Workspace`, user.id);
      const membership = addMember(workspace.id, user.id, 'owner');
      return { workspace, membership, role: membership.role };
    }),
    claimGuest: jest.fn(async (userId, input) => {
      if (guestSecrets.get(input.workspaceId) !== input.claimSecret) {
        throw new Error('Invalid or expired guest claim');
      }
      guestSecrets.delete(input.workspaceId);
      const workspace = workspaces.get(input.workspaceId) as Workspace;
      // Guest owner membership is replaced by the claimant.
      for (let i = members.length - 1; i >= 0; i--) {
        if (members[i].workspaceId === workspace.id) members.splice(i, 1);
      }
      const membership = addMember(workspace.id, userId, 'owner');
      return { workspace, membership };
    }),
    acceptInvite: jest.fn(async (token, userId) => {
      const invite = invites.get(token);
      if (!invite || invite.used) throw new Error('Invite not found');
      const user = users.get(userId);
      if (user?.email.toLowerCase() !== invite.email.toLowerCase()) {
        throw new Error('Invite email does not match the signed-in user');
      }
      invite.used = true;
      return addMember(invite.workspaceId, userId, invite.role);
    }),
    findWorkspace: jest.fn(async (id) => workspaces.get(id) ?? null),
  };

  return {
    deps,
    workspaces,
    members,
    createUser(email: string, name = 'Dana'): User {
      const user = {
        id: `usr_${++seq}` as UserId,
        email,
        name,
        createdAt: now,
        updatedAt: now,
      } as unknown as User;
      users.set(user.id, user);
      return user;
    },
    createGuestWorkspace(): { workspaceId: WorkspaceId; claimSecret: string } {
      const guestUser = `usr_guest_${++seq}` as UserId;
      const ws = addWorkspace('Acme', guestUser);
      addMember(ws.id, guestUser, 'owner');
      const claimSecret = `secret_${seq}`;
      guestSecrets.set(ws.id, claimSecret);
      return { workspaceId: ws.id, claimSecret };
    },
    createInvite(email: string): { token: string; workspaceId: WorkspaceId } {
      const ownerId = `usr_owner_${++seq}` as UserId;
      const ws = addWorkspace('Team', ownerId);
      addMember(ws.id, ownerId, 'owner');
      const token = `tok_${seq}`;
      invites.set(token, { workspaceId: ws.id, email, role: 'member', used: false });
      return { token, workspaceId: ws.id };
    },
    workspacesOwnedBy(userId: UserId): Workspace[] {
      return [...workspaces.values()].filter((w) => w.ownerId === userId);
    },
    membershipsOf(userId: UserId): Member[] {
      return members.filter((m) => m.userId === userId);
    },
  };
}

describe('SignupWorkspaceService', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('plain signup → exactly one (default) workspace', async () => {
    const world = createWorld();
    const user = world.createUser('dana@example.com');

    const result = await new SignupWorkspaceService(world.deps).resolveForNewUser(
      user,
    );

    expect(result.appliedIntent).toBeNull();
    expect(result.role).toBe('owner');
    expect(world.workspacesOwnedBy(user.id)).toHaveLength(1);
    expect(world.membershipsOf(user.id)).toHaveLength(1);
    expect(result.workspace.name).toBe("Dana's Workspace");
  });

  it('guest claim signup → one workspace, the claimed one, no default created', async () => {
    const world = createWorld();
    const guest = world.createGuestWorkspace();
    const user = world.createUser('dana@example.com');
    const before = world.workspaces.size;

    const result = await new SignupWorkspaceService(world.deps).resolveForNewUser(
      user,
      { kind: 'guest_claim', ...guest },
    );

    expect(result.appliedIntent).toBe('guest_claim');
    expect(result.workspace.id).toBe(guest.workspaceId);
    expect(result.role).toBe('owner');
    expect(world.deps.resolveDefault).not.toHaveBeenCalled();
    expect(world.workspaces.size).toBe(before);
    expect(world.membershipsOf(user.id)).toHaveLength(1);
  });

  it('invite signup → one membership in the inviting workspace, zero extra workspaces', async () => {
    const world = createWorld();
    const invite = world.createInvite('Invitee@Example.com');
    const user = world.createUser('invitee@example.com');
    const before = world.workspaces.size;

    const result = await new SignupWorkspaceService(world.deps).resolveForNewUser(
      user,
      { kind: 'invite', token: invite.token },
    );

    expect(result.appliedIntent).toBe('invite');
    expect(result.workspace.id).toBe(invite.workspaceId);
    expect(result.role).toBe('member');
    expect(world.deps.resolveDefault).not.toHaveBeenCalled();
    expect(world.workspaces.size).toBe(before);
    expect(world.workspacesOwnedBy(user.id)).toHaveLength(0);
    expect(world.membershipsOf(user.id)).toHaveLength(1);
  });

  it('falls back to a default workspace when the guest claim is invalid', async () => {
    const world = createWorld();
    const guest = world.createGuestWorkspace();
    const user = world.createUser('dana@example.com');

    const result = await new SignupWorkspaceService(world.deps).resolveForNewUser(
      user,
      { kind: 'guest_claim', workspaceId: guest.workspaceId, claimSecret: 'wrong' },
    );

    expect(result.appliedIntent).toBeNull();
    expect(result.workspace.id).not.toBe(guest.workspaceId);
    expect(world.membershipsOf(user.id)).toHaveLength(1);
  });

  it('falls back to a default workspace when the invite is for another email', async () => {
    const world = createWorld();
    const invite = world.createInvite('someone-else@example.com');
    const user = world.createUser('dana@example.com');

    const result = await new SignupWorkspaceService(world.deps).resolveForNewUser(
      user,
      { kind: 'invite', token: invite.token },
    );

    expect(result.appliedIntent).toBeNull();
    expect(result.workspace.id).not.toBe(invite.workspaceId);
    expect(world.workspacesOwnedBy(user.id)).toHaveLength(1);
    expect(world.membershipsOf(user.id)).toHaveLength(1);
  });
});
