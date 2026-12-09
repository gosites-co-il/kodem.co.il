import { ExecutionContext, Injectable, Logger, mixin, Type } from '@nestjs/common';
import { AuthGuard, IAuthGuard } from '@nestjs/passport';
import { Response } from 'express';

export type LoginOAuthProvider = 'google' | 'github' | 'facebook';

const ENV_PREFIX: Record<LoginOAuthProvider, string> = {
  google: 'GOOGLE',
  github: 'GITHUB',
  facebook: 'FACEBOOK',
};

/** Values the strategies and Bicep fall back to when no real client is configured. */
const PLACEHOLDER_VALUES = new Set([
  'google-client-id',
  'google-client-secret',
  'github-client-id',
  'github-client-secret',
  'facebook-client-id',
  'facebook-client-secret',
]);

function isRealValue(value: string | undefined): boolean {
  const trimmed = value?.trim();
  return Boolean(trimmed) && !PLACEHOLDER_VALUES.has(trimmed as string);
}

/** True when the provider's login client id and secret are set to real values. */
export function isLoginOAuthConfigured(provider: LoginOAuthProvider): boolean {
  const prefix = ENV_PREFIX[provider];
  return (
    isRealValue(process.env[`${prefix}_CLIENT_ID`]) &&
    isRealValue(process.env[`${prefix}_CLIENT_SECRET`])
  );
}

function redirectToLogin(context: ExecutionContext, errorCode: string): void {
  const res = context.switchToHttp().getResponse<Response>();
  if (!res.headersSent) {
    const appUrl = process.env['APP_URL'] ?? 'http://localhost:3000';
    res.redirect(`${appUrl}/login?error=${errorCode}`);
  }
}

/**
 * Login OAuth guard: refuses providers that are not configured, and redirects to
 * the login page on any failure instead of returning a raw 401.
 */
export function OAuthLoginGuard(provider: LoginOAuthProvider): Type<IAuthGuard> {
  @Injectable()
  class OAuthLoginGuardMixin extends AuthGuard(provider) {
    private readonly logger = new Logger(`OAuthLoginGuard:${provider}`);

    getAuthenticateOptions() {
      return { session: false };
    }

    async canActivate(context: ExecutionContext): Promise<boolean> {
      if (!isLoginOAuthConfigured(provider)) {
        this.logger.warn(`[oauth] ${provider} login is not configured`);
        redirectToLogin(context, 'oauth_unavailable');
        return false;
      }
      try {
        return (await super.canActivate(context)) as boolean;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(`[oauth] ${provider} AuthGuard failed: ${message}`);
        redirectToLogin(context, 'oauth_failed');
        return false;
      }
    }
  }
  return mixin(OAuthLoginGuardMixin);
}

/** Google OAuth guard (kept as a named export for existing imports). */
export const GoogleAuthGuard = OAuthLoginGuard('google');
