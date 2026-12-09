import type {
  Member,
  RegisterInput,
  SignupIntent,
  User,
  UserId,
  Workspace,
  WorkspaceId,
} from '@kodem/contracts';

// Keep AuthService DB-free: every collaborator it news up is stubbed.
const createWithPassword = jest.fn();
jest.mock('@kodem/platform/identity', () => ({
  UserService: jest.fn().mockImplementation(() => ({ createWithPassword })),
}));
jest.mock('@kodem/platform/notifications', () => ({
  NotificationService: jest.fn().mockImplementation(() => ({
    notify: jest.fn(),
  })),
}));
jest.mock('@kodem/platform/audit', () => ({
  AuditService: jest.fn().mockImplementation(() => ({ record: jest.fn() })),
}));
jest.mock('@kodem/platform/legal', () => ({
  validateSignupConsents: jest.fn(() => ({ ok: true })),
}));
jest.mock('@kodem/platform/legal/consent', () => ({
  LegalConsentService: jest.fn().mockImplementation(() => ({
    recordSignupConsents: jest.fn(),
  })),
}));
const resolveForUser = jest.fn();
jest.mock('@kodem/platform/workspace', () => ({
  WorkspaceResolver: jest.fn().mockImplementation(() => ({ resolveForUser })),
  WorkspaceService: jest.fn().mockImplementation(() => ({})),
  createSignupWorkspaceService: jest.fn(() => {
    throw new Error('tests must inject signupWorkspace');
  }),
}));
jest.mock('@kodem/database', () => ({
  UserRepository: jest.fn().mockImplementation(() => ({})),
}));
jest.mock('../token/auth-token.service', () => ({
  AuthTokenService: jest.fn().mockImplementation(() => ({
    issue: jest.fn(async () => ({ raw: 'raw-token' })),
  })),
}));

import { JwtService } from '../jwt/jwt.service';
import { AuthService } from './auth.service';

const now = new Date();
const user = {
  id: 'usr_new' as UserId,
  email: 'dana@example.com',
  name: 'Dana',
  emailVerifiedAt: now, // skip verification email
  createdAt: now,
  updatedAt: now,
} as unknown as User;

function resolved(workspaceId: string, role: Member['role']) {
  return {
    workspace: { id: workspaceId as WorkspaceId } as Workspace,
    membership: {
      id: 'mem_1' as Member['id'],
      workspaceId: workspaceId as WorkspaceId,
      userId: user.id,
      role,
      createdAt: now,
      updatedAt: now,
    },
    role,
  };
}

const baseInput: RegisterInput = {
  email: user.email,
  name: user.name,
  password: 'password123',
  legalConsents: [],
};

describe('AuthService.register signup intent', () => {
  const resolveForNewUser = jest.fn();
  const service = new AuthService(new JwtService({ secret: 'test' }), {
    signupWorkspace: { resolveForNewUser } as unknown as NonNullable<
      NonNullable<ConstructorParameters<typeof AuthService>[1]>['signupWorkspace']
    >,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    createWithPassword.mockResolvedValue(user);
  });

  it('plain signup delegates without intent and lands in the default workspace', async () => {
    resolveForNewUser.mockResolvedValue({
      ...resolved('ws_default', 'owner'),
      appliedIntent: null,
    });

    const result = await service.register(baseInput);

    expect(resolveForNewUser).toHaveBeenCalledWith(user, undefined);
    expect(result.workspace.id).toBe('ws_default');
    expect(result.signupIntentApplied).toBe(false);
    // Registration never resolves workspaces a second time (no extra default).
    expect(resolveForUser).not.toHaveBeenCalled();
  });

  it.each<[string, SignupIntent, string, Member['role']]>([
    [
      'guest claim',
      {
        kind: 'guest_claim',
        workspaceId: 'ws_guest' as WorkspaceId,
        claimSecret: 's3cret',
      },
      'ws_guest',
      'owner',
    ],
    ['invite', { kind: 'invite', token: 'tok' }, 'ws_team', 'member'],
  ])(
    '%s signup passes the intent through and issues a session for that workspace',
    async (_label, intent, workspaceId, role) => {
      resolveForNewUser.mockResolvedValue({
        ...resolved(workspaceId, role),
        appliedIntent: intent.kind,
      });

      const result = await service.register({ ...baseInput, intent });

      expect(resolveForNewUser).toHaveBeenCalledTimes(1);
      expect(resolveForNewUser).toHaveBeenCalledWith(user, intent);
      expect(resolveForUser).not.toHaveBeenCalled();
      expect(result.workspace.id).toBe(workspaceId);
      expect(result.role).toBe(role);
      expect(result.signupIntentApplied).toBe(true);
      expect(result).not.toHaveProperty('appliedIntent');
    },
  );
});
