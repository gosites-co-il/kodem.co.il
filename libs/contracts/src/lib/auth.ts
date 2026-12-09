import { RoleName } from './role';
import { User } from './user';
import { Workspace } from './workspace';
import { Member } from './member';
import { UserId, WorkspaceId } from './ids';

export type AuthTokenType =
  | 'password_reset'
  | 'email_verification'
  | 'refresh';

export interface JwtPayload {
  sub: UserId;
  email: string;
  workspaceId: WorkspaceId;
  role: RoleName;
  /** Present when the session is an ephemeral marketing-hero guest. */
  guest?: boolean;
  /** Present when a platform super admin is operating inside another workspace. */
  impersonating?: boolean;
  typ?: 'access';
  iat?: number;
  exp?: number;
}

export interface PlatformContext {
  user: User;
  workspace: Workspace;
  role: RoleName;
  membership: Member;
  /** True when this session is a super admin inside a workspace they do not belong to. */
  impersonating?: boolean;
}

import { LegalConsentAcceptanceInput } from './legal';

export interface RegisterInput {
  email: string;
  name: string;
  password: string;
  /** Required TERMS + PRIVACY acceptances for the current published versions. */
  legalConsents: LegalConsentAcceptanceInput[];
  /**
   * Why this account is being created. When present, registration joins that
   * workspace instead of creating a default "<name>'s Workspace".
   */
  intent?: SignupIntent;
}

/**
 * Workspace the new account should land in, known at signup time.
 * - `guest_claim`: take over the guest workspace from the marketing discovery funnel.
 * - `invite`: join the workspace behind a pending invite token.
 */
export type SignupIntent =
  | { kind: 'guest_claim'; workspaceId: WorkspaceId; claimSecret: string }
  | { kind: 'invite'; token: string };

/** Validate an untrusted request body field into a SignupIntent (or undefined). */
export function parseSignupIntent(raw: unknown): SignupIntent | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Record<string, unknown>;
  if (value['kind'] === 'guest_claim') {
    const workspaceId = value['workspaceId'];
    const claimSecret = value['claimSecret'];
    if (
      typeof workspaceId === 'string' &&
      workspaceId.trim() &&
      typeof claimSecret === 'string' &&
      claimSecret.trim()
    ) {
      return {
        kind: 'guest_claim',
        workspaceId: workspaceId.trim() as WorkspaceId,
        claimSecret: claimSecret.trim(),
      };
    }
    return undefined;
  }
  if (value['kind'] === 'invite') {
    const token = value['token'];
    if (typeof token === 'string' && token.trim()) {
      return { kind: 'invite', token: token.trim() };
    }
  }
  return undefined;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface AuthResult {
  /** Short-lived access token (never put in URLs). */
  accessToken: string;
  /** @deprecated Prefer accessToken — kept for gradual client migration. */
  token: string;
  user: User;
  workspace: Workspace;
  role: RoleName;
  emailVerified: boolean;
}

/** Guest bootstrap response — auth session plus claim secret + setup state. */
export interface GuestSetupResult extends AuthResult {
  claimSecret: string;
  setup: import('./workspace-setup').SetupStateResponse;
}

export interface PasswordResetRequestInput {
  email: string;
}

export interface PasswordResetConfirmInput {
  token: string;
  password: string;
}

export interface EmailVerifyInput {
  token: string;
}

export interface RefreshResult {
  accessToken: string;
  token: string;
  user: User;
  workspace: Workspace;
  role: RoleName;
}
