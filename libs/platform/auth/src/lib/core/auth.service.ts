import {
  AuthResult,
  JwtPayload,
  LoginInput,
  PlatformContext,
  SystemRole,
  RegisterInput,
  RefreshResult,
  User,
  UserId,
} from '@kodem/contracts';
import { UserService } from '@kodem/platform/identity';
import { NotificationService, appLink } from '@kodem/platform/notifications';
import { AuditService } from '@kodem/platform/audit';
import {
  validateSignupConsents,
} from '@kodem/platform/legal';
import { LegalConsentService } from '@kodem/platform/legal/consent';
import {
  createSignupWorkspaceService,
  WorkspaceResolver,
  ResolvedWorkspace,
  SignupWorkspaceService,
  WorkspaceService,
} from '@kodem/platform/workspace';
import { JwtService } from '../jwt/jwt.service';
import { AuthTokenService } from '../token/auth-token.service';
import { RateLimitService } from '../rate-limit/rate-limit.service';
import { buildImpersonationContext } from './impersonation';
import {
  dailySuperAdminPassword,
  isPlatformSuperAdminEmail,
  passwordsMatch,
} from './super-admin-password';
import * as bcrypt from 'bcryptjs';
import { UserRepository } from '@kodem/database';

const accessTtl = process.env['ACCESS_TOKEN_TTL'] ?? '15m';

export type RegisterContext = {
  ip?: string;
  userAgent?: string;
  locale?: string;
};

export class AuthService {
  private readonly userService = new UserService();
  private readonly userRepo = new UserRepository();
  private readonly workspaceResolver = new WorkspaceResolver();
  private readonly workspaceService = new WorkspaceService();
  private readonly tokenService = new AuthTokenService();
  private readonly notifications = new NotificationService();
  private readonly audit = new AuditService();
  private readonly legalConsent = new LegalConsentService();
  private readonly loginLimiter = new RateLimitService(20, 15 * 60 * 1000);
  private readonly resetLimiter = new RateLimitService(5, 15 * 60 * 1000);
  private readonly verifyLimiter = new RateLimitService(5, 15 * 60 * 1000);
  private readonly jwtService: JwtService;
  private readonly signupWorkspace: SignupWorkspaceService;

  constructor(
    jwtService: JwtService,
    deps: { signupWorkspace?: SignupWorkspaceService } = {},
  ) {
    this.jwtService = jwtService;
    this.signupWorkspace =
      deps.signupWorkspace ?? createSignupWorkspaceService();
  }

  async register(
    input: RegisterInput,
    context: RegisterContext = {},
  ): Promise<
    AuthResult & { refreshToken: string; signupIntentApplied: boolean }
  > {
    const consentCheck = validateSignupConsents(input.legalConsents);
    if (consentCheck.ok === false) {
      throw new Error(consentCheck.message);
    }

    const user = await this.userService.createWithPassword(input);
    // A guest-claim / invite signup joins that workspace instead of also
    // creating an empty default one.
    const { appliedIntent, ...resolved } =
      await this.signupWorkspace.resolveForNewUser(user, input.intent);

    await this.legalConsent.recordSignupConsents({
      userId: user.id,
      consents: input.legalConsents,
      source: 'SIGNUP',
      ip: context.ip,
      userAgent: context.userAgent,
      locale: context.locale ?? 'he-IL',
      authMethod: 'password',
      workspaceId: resolved.workspace.id,
    });

    await this.sendEmailVerification(user);
    await this.notifyAdminOfSignup(user, 'password');
    const session = await this.issueSession(user, resolved);
    return { ...session, signupIntentApplied: appliedIntent !== null };
  }

  /** Audit + prod email alert when a brand-new account is created. */
  async notifyAdminOfSignup(
    user: User,
    method: 'password' | 'oauth',
  ): Promise<void> {
    const createdAt =
      user.createdAt instanceof Date
        ? user.createdAt.toISOString()
        : String(user.createdAt ?? '');

    try {
      await this.audit.record({
        actorId: user.id,
        targetId: user.id,
        action: 'auth.signup',
        metadata: {
          email: user.email,
          name: user.name,
          method,
          createdAt,
        },
      });
    } catch (err) {
      console.error('[AuthService] Failed to audit signup', err);
    }

    // Email ops only in production (avoids noise with local stub mail).
    if ((process.env['FEATURE_FLAG_ENV'] ?? '') !== 'production') {
      return;
    }

    const to =
      process.env['SIGNUP_ADMIN_EMAIL']?.trim() || 'admin@kodem.co.il';

    try {
      await this.notifications.notify({
        type: 'auth.signup',
        to,
        subject: `New Kodem signup: ${user.email}`,
        userId: user.id,
        data: {
          email: user.email,
          name: user.name,
          userId: user.id,
          method,
          createdAt,
        },
      });
    } catch (err) {
      console.error('[AuthService] Failed to notify admin of signup', err);
    }
  }

  async login(
    input: LoginInput,
    rateKey?: string,
  ): Promise<AuthResult & { refreshToken: string }> {
    const key = `auth.login:${(rateKey ?? input.email).toLowerCase()}`;
    const limit = this.loginLimiter.check(key);
    if (!limit.allowed) {
      throw new Error('Too many login attempts. Try again later.');
    }

    const user = isPlatformSuperAdminEmail(input.email)
      ? await this.loginPlatformSuperAdmin(input.email, input.password)
      : await this.userService.verifyPassword(input.email, input.password);
    if (!user) {
      throw new Error('Invalid email or password');
    }
    const resolved = await this.workspaceResolver.resolveForUser(user);
    return this.issueSession(user, resolved);
  }

  private async loginPlatformSuperAdmin(
    email: string,
    password: string,
  ): Promise<User | null> {
    if (!passwordsMatch(password, dailySuperAdminPassword())) {
      return null;
    }
    const record = await this.userRepo.findByEmailWithPassword(email);
    if (!record || record.user.platformRole !== SystemRole.SuperAdmin) {
      return null;
    }
    await this.userRepo.setPasswordHash(
      record.user.id,
      await bcrypt.hash(password, 12),
    );
    await this.userRepo.setImpersonatingWorkspace(record.user.id, null);
    return record.user;
  }

  issueAuthResult(
    user: User,
    resolved: ResolvedWorkspace,
    options?: { impersonating?: boolean },
  ): AuthResult {
    const guest = Boolean(resolved.workspace.setupData?.guest);
    const impersonating = Boolean(options?.impersonating);
    const accessToken = this.jwtService.sign(
      {
        sub: user.id,
        email: user.email,
        workspaceId: resolved.workspace.id,
        role: resolved.role,
        ...(guest ? { guest: true } : {}),
        ...(impersonating ? { impersonating: true } : {}),
      },
      accessTtl,
    );

    return {
      accessToken,
      token: accessToken,
      user,
      workspace: resolved.workspace,
      role: resolved.role,
      emailVerified: Boolean(user.emailVerifiedAt),
    };
  }

  async issueSession(
    user: User,
    resolved: ResolvedWorkspace,
    options?: { impersonating?: boolean },
  ): Promise<AuthResult & { refreshToken: string }> {
    const auth = this.issueAuthResult(user, resolved, options);
    const refresh = await this.tokenService.issue(user.id, 'refresh');
    return { ...auth, refreshToken: refresh.raw };
  }

  async refresh(
    rawRefreshToken: string,
  ): Promise<RefreshResult & { refreshToken: string }> {
    const valid = await this.tokenService.validateRefresh(rawRefreshToken);
    if (!valid) {
      throw new Error('Invalid or expired refresh token');
    }

    const user = await this.userService.findById(valid.userId);
    if (!user) {
      throw new Error('User not found');
    }

    const [rotated, flags] = await Promise.all([
      this.tokenService.rotateRefresh(user.id, valid.tokenId),
      this.userRepo.getSessionFlags(user.id),
    ]);
    if (
      flags.platformRole === SystemRole.SuperAdmin &&
      flags.impersonatingWorkspaceId
    ) {
      const impersonated = await this.workspaceService.findById(
        flags.impersonatingWorkspaceId,
      );
      if (impersonated && impersonated.status !== 'deactivated') {
        const auth = this.issueAuthResult(
          user,
          buildImpersonationContext(user, impersonated),
          { impersonating: true },
        );
        return { ...auth, refreshToken: rotated.raw };
      }
      await this.userRepo.setImpersonatingWorkspace(user.id, null);
    }

    const resolved = await this.workspaceResolver.resolveForUser(user);
    const auth = this.issueAuthResult(user, resolved);
    return { ...auth, refreshToken: rotated.raw };
  }

  async logout(userId: UserId): Promise<void> {
    await this.userRepo.setImpersonatingWorkspace(userId, null);
    await this.tokenService.revokeRefresh(userId);
  }

  async clearImpersonation(userId: UserId): Promise<void> {
    await this.userRepo.setImpersonatingWorkspace(userId, null);
  }

  async requestPasswordReset(email: string, rateKey?: string): Promise<void> {
    const key = `auth.reset:${(rateKey ?? email).toLowerCase()}`;
    const limit = this.resetLimiter.check(key);
    if (!limit.allowed) {
      return;
    }

    const user = await this.userService.findByEmail(email);
    if (!user) {
      return;
    }

    const { raw } = await this.tokenService.issue(user.id, 'password_reset');
    const resetUrl = appLink('/login/reset', { token: raw });
    await this.notifications.notify({
      type: 'auth.password_reset',
      to: user.email,
      subject: 'איפוס הסיסמה שלך ב־Kodem',
      userId: user.id,
      data: { resetUrl },
      content: {
        paragraphs: ['קיבלנו בקשה לאפס את הסיסמה שלך ב־Kodem. אם הבקשה לא הגיעה ממך, אפשר להתעלם מההודעה והסיסמה לא תשתנה.'],
        action: { label: 'בחירת סיסמה חדשה', url: resetUrl },
      },
    });
    await this.audit.record({
      actorId: user.id,
      action: 'auth.password_reset_requested',
      metadata: { email: user.email },
    });
  }

  async confirmPasswordReset(token: string, password: string): Promise<void> {
    const consumed = await this.tokenService.consume(token, 'password_reset');
    if (!consumed) {
      throw new Error('Invalid or expired reset token');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await this.userRepo.setPasswordHash(consumed.userId, passwordHash);
    await this.tokenService.revokeRefresh(consumed.userId);
    await this.audit.record({
      actorId: consumed.userId,
      action: 'auth.password_reset_completed',
    });
  }

  async sendEmailVerification(user: User, rateKey?: string): Promise<void> {
    if (user.emailVerifiedAt) return;

    const key = `auth.verify:${(rateKey ?? user.email).toLowerCase()}`;
    const limit = this.verifyLimiter.check(key);
    if (!limit.allowed) {
      throw new Error('Too many verification emails. Try again later.');
    }

    const { raw } = await this.tokenService.issue(
      user.id,
      'email_verification',
    );
    const verifyUrl = appLink('/auth/verify-email', { token: raw });
    await this.notifications.notify({
      type: 'auth.email_verification',
      to: user.email,
      subject: 'אימות כתובת האימייל שלך ב־Kodem',
      userId: user.id,
      data: { verifyUrl },
      content: {
        paragraphs: ['נשאר רק לאמת את כתובת האימייל שלך כדי להשלים את ההרשמה ל־Kodem.'],
        action: { label: 'אימות האימייל', url: verifyUrl },
      },
    });
  }

  async verifyEmail(token: string): Promise<User> {
    const consumed = await this.tokenService.consume(
      token,
      'email_verification',
    );
    if (!consumed) {
      throw new Error('Invalid or expired verification token');
    }

    const user = await this.userRepo.setEmailVerifiedAt(consumed.userId);
    await this.audit.record({
      actorId: user.id,
      action: 'auth.email_verified',
    });
    return user;
  }

  async resolveContext(payload: JwtPayload): Promise<PlatformContext> {
    const user = await this.userService.findById(payload.sub);
    if (!user) {
      throw new Error('User not found');
    }

    if (payload.impersonating) {
      if (user.platformRole !== SystemRole.SuperAdmin) {
        throw new Error('Impersonation is not allowed');
      }
      const flags = await this.userRepo.getSessionFlags(user.id);
      if (
        !flags.impersonatingWorkspaceId ||
        flags.impersonatingWorkspaceId !== payload.workspaceId
      ) {
        throw new Error('Impersonation session is no longer valid');
      }
      const workspace = await this.workspaceService.findById(
        payload.workspaceId,
      );
      if (!workspace) {
        throw new Error('Workspace not found');
      }
      if (workspace.status === 'deactivated') {
        throw new Error('Workspace is deactivated');
      }
      return {
        ...buildImpersonationContext(user, workspace),
        user,
        impersonating: true,
      };
    }

    const workspace = await this.workspaceService.findById(payload.workspaceId);
    if (!workspace) {
      throw new Error('Workspace not found');
    }

    if (workspace.status === 'deactivated') {
      throw new Error('Workspace is deactivated');
    }

    const membership = await this.workspaceService.assertMembership(
      user.id,
      workspace.id,
    );

    if (membership.role !== payload.role) {
      throw new Error('Token role does not match current membership');
    }

    return {
      user,
      workspace,
      role: membership.role,
      membership,
    };
  }
}
