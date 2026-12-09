'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type {
  GuestSetupResult,
  SetupStateResponse,
  SetupStepId,
} from '@kodem/contracts';
import { resolveSetupStepId } from '@kodem/contracts';
import { api, isApiError } from '../../lib/api';
import { clearToken, getToken } from '../../lib/auth/storage';
import {
  clearGuestClaim,
  readGuestClaim,
  storeGuestClaim,
} from '../../lib/auth/guest-claim';
import {
  clearGuestReturnTo,
  readGuestReturnTo,
  storeGuestReturnTo,
} from '../../lib/auth/guest-return';
import { resolveMarketingReturnUrl } from '../../lib/marketing-origin';
import { ROUTES } from '../../lib/constants';
import {
  isSetupStartOverPath,
  setupHrefForState,
  setupStartOverHref,
  setupStepHref,
} from '../../lib/setup/routes';
import { useAuth } from '../../providers/auth-provider';
import { SetupShell } from './setup-shell';
import { SetupFrame } from './setup-frame';
import type { SetupStepperStep } from './setup-stepper';
import { IdentityScreen } from './screens/identity-screen';
import { BusinessDiscoveryScreen } from './screens/business-discovery-screen';
import { BusinessUnderstandingScreen } from './screens/business-understanding-screen';
import { ConnectionsScreen } from './screens/connections-screen';
import { ReadyScreen } from './screens/ready-screen';
import { BusinessLinkForm } from './screens/business-link-form';

/** Provisional labels for the horizontal stepper. */
const SETUP_STEPPER_STEPS: readonly SetupStepperStep[] = [
  { id: 'welcome', label: 'זהות' },
  { id: 'business_discovery', label: 'פרטים' },
  { id: 'business_understanding', label: 'פרופיל' },
  { id: 'connections', label: 'חיבורים' },
  { id: 'ready', label: 'מתחילים לעבוד' },
];

/** Guest path: discovery → understanding → account (auth) → connections → ready. */
const GUEST_STEPPER_STEPS: readonly SetupStepperStep[] = [
  { id: 'business_discovery', label: 'פרטים' },
  { id: 'business_understanding', label: 'פרופיל' },
  { id: 'identity', label: 'זהות' },
  { id: 'connections', label: 'חיבורים' },
  { id: 'ready', label: 'מתחילים לעבוד' },
];

/** Brand panel copy per setup step (right/start panel). */
const SETUP_BRAND_COPY: Record<
  string,
  { title: string; subtitle: string }
> = {
  welcome: {
    title: 'בונים את סביבת העבודה',
    subtitle: 'שם הסביבה וכתובת ייחודית — ואפשר להמשיך.',
  },
  identity: {
    title: 'שומרים את ההתקדמות',
    subtitle: 'צרו חשבון או התחברו כדי להמשיך לחיבורים ולסביבת העבודה.',
  },
  business_discovery: {
    title: 'מזהים את העסק',
    subtitle: 'סורקים את האתר והנוכחות הדיגיטלית — וממלאים את הפרטים בשבילכם.',
  },
  business_understanding: {
    title: 'מבינים את העסק',
    subtitle: 'מרכיבים תמונה ברורה מהמידע שנאסף — לבדיקה ולאישור שלכם.',
  },
  connections: {
    title: 'מחברים כלים',
    subtitle: 'חברו מערכות שכבר עובדים איתן — או דלגו והמשיכו.',
  },
  ready: {
    title: 'מתחילים לעבוד',
    subtitle: 'מסיימים לחשב ומיד אפשר להיכנס לסביבת העבודה.',
  },
};

/** Nothing to poll before a guest workspace exists. */
async function noopRefresh(): Promise<void> {
  return undefined;
}

function normalizeWebsiteUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/** Marketing hero hands off either a website URL or a business name. */
function hasLandingBootstrap(params: {
  get(name: string): string | null;
}): boolean {
  return Boolean(
    params.get('websiteUrl')?.trim() || params.get('businessName')?.trim(),
  );
}

function guestStepperActiveId(stepId: string): string {
  if (
    stepId === 'identity' ||
    stepId === 'welcome' ||
    stepId === 'connections' ||
    stepId === 'ready'
  ) {
    return 'identity';
  }
  return stepId;
}

export function SetupJourney() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { setSession } = useAuth();
  const [state, setState] = useState<SetupStateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Guest bootstrap by name hit the search rate limit: offer a link instead. */
  const [guestLinkFallback, setGuestLinkFallback] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  /** Bumps on start-over so IdentityScreen remounts even if URL stays /setup/welcome. */
  const [identityEpoch, setIdentityEpoch] = useState(0);
  const loadGeneration = useRef(0);
  const guestBootstrapDone = useRef(false);
  const startOverStarted = useRef(false);

  const clearWebsiteUrlQuery = useCallback(() => {
    if (
      !searchParams.get('websiteUrl') &&
      !searchParams.get('businessName') &&
      !searchParams.get('returnTo')
    ) {
      return;
    }
    router.replace(pathname);
  }, [pathname, router, searchParams]);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    try {
      const next = await api.getSetup();
      if (generation !== loadGeneration.current) return;
      setState(next);
      setError(null);
    } catch (err) {
      if (generation !== loadGeneration.current) return;
      setError(
        isApiError(err) ? err.message : 'לא ניתן לטעון את ההגדרה.',
      );
    } finally {
      if (generation === loadGeneration.current) {
        setIsLoading(false);
      }
    }
  }, []);

  /** Store the new guest's claim + session and show its setup. */
  const adoptGuest = useCallback(
    (guest: GuestSetupResult) => {
      storeGuestClaim({
        workspaceId: guest.workspace.id,
        claimSecret: guest.claimSecret,
      });
      setSession({
        user: guest.user,
        workspace: guest.workspace,
        role: guest.role,
        token: guest.accessToken ?? guest.token,
      });
      setState(guest.setup);
    },
    [setSession],
  );

  /** Rate-limited name bootstrap → continue as a guest from a pasted link. */
  const startGuestFromLink = useCallback(
    async (url: string) => {
      const guest = await api.createGuestSetup({
        websiteUrl: normalizeWebsiteUrl(url),
      });
      adoptGuest(guest);
      setGuestLinkFallback(false);
      setError(null);
      clearWebsiteUrlQuery();
    },
    [adoptGuest, clearWebsiteUrlQuery],
  );

  // Guest bootstrap from marketing hero (websiteUrl or businessName).
  // Read the landing query once so clearing it does not cancel this request.
  const landingQuery = useRef(searchParams);
  const clearLandingQuery = useRef(clearWebsiteUrlQuery);
  const isSubmittingRef = useRef(isSubmitting);
  useEffect(() => {
    clearLandingQuery.current = clearWebsiteUrlQuery;
  }, [clearWebsiteUrlQuery]);
  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);
  useEffect(() => {
    let ignore = false;
    const params = landingQuery.current;
    const returnToParam = params.get('returnTo');
    if (returnToParam?.trim()) {
      storeGuestReturnTo(resolveMarketingReturnUrl(returnToParam));
    }

    if (guestBootstrapDone.current) {
      return () => {
        ignore = true;
      };
    }
    guestBootstrapDone.current = true;
    const rawUrl = params.get('websiteUrl')?.trim() ?? '';
    const businessName = params.get('businessName')?.trim() ?? '';
    if (!rawUrl && !businessName) {
      void (async () => {
        try {
          const next = await api.getSetup();
          if (ignore) return;
          setState(next);
          setError(null);
        } catch (err) {
          if (ignore) return;
          setError(
            isApiError(err) ? err.message : 'לא ניתן לטעון את ההגדרה.',
          );
        } finally {
          setIsLoading(false);
        }
      })();
      return () => {
        ignore = true;
      };
    }

    // websiteUrl wins when both are present (same rule as the API).
    const websiteUrl = rawUrl ? normalizeWebsiteUrl(rawUrl) : '';
    void (async () => {
      setIsLoading(true);
      setError(null);
      try {
        const token = getToken();
        if (token) {
          try {
            const existing = await api.getSetup();
            if (ignore) return;
            if (existing.setup.guest) {
              // Marketing re-entry must start a new guest — reusing one that
              // already reached auth handoff would bounce straight to signup.
              await api.logout().catch(() => undefined);
              if (ignore) return;
              clearToken();
            } else if (existing.workspace.onboardingStatus !== 'COMPLETED') {
              // Logged-in non-guest: seed URL / name into current incomplete setup.
              if (websiteUrl) {
                const next = await api.discoverWebsite(websiteUrl);
                if (ignore) return;
                setState(next);
              } else {
                try {
                  const next = await api.searchBusiness(businessName);
                  if (ignore) return;
                  setState(next);
                } catch (searchErr) {
                  // Never turn a real account into a guest because search failed.
                  if (ignore) return;
                  setState(existing);
                  setError(
                    isApiError(searchErr)
                      ? searchErr.message
                      : 'החיפוש נכשל. אפשר להדביק לינק לאתר או לרשת במקום.',
                  );
                }
              }
              clearLandingQuery.current();
              return;
            }
          } catch {
            // Fall through to create a fresh guest session.
            if (ignore) return;
          }
        }

        const guest = await api.createGuestSetup(
          websiteUrl ? { websiteUrl } : { businessName },
        );
        if (ignore) return;
        adoptGuest(guest);
        clearLandingQuery.current();
      } catch (err) {
        if (ignore) return;
        if (!websiteUrl && isApiError(err) && err.status === 429) {
          setGuestLinkFallback(true);
        }
        setError(
          isApiError(err)
            ? err.message
            : 'לא ניתן להתחיל הגדרה כאורח. נסו שוב.',
        );
      } finally {
        setIsLoading(false);
      }
    })();
    return () => {
      ignore = true;
    };
  }, [adoptGuest]);

  // Visiting /setup/start-over ensures a manual identity reset.
  useEffect(() => {
    if (!state || isLoading || isSubmittingRef.current) return;
    if (!isSetupStartOverPath(pathname)) return;
    if (state.setup.guest) return;
    // Already past identity — sync will leave start-over; do not wipe again.
    if (state.setup.identityComplete) return;
    if (
      resolveSetupStepId(state.step) === 'welcome' &&
      state.setup.identityMode === 'manual'
    ) {
      return;
    }
    if (startOverStarted.current) return;
    startOverStarted.current = true;

    let ignore = false;
    void (async () => {
      setIsSubmitting(true);
      setError(null);
      loadGeneration.current += 1;
      try {
        const next = await api.startOverSetup();
        if (ignore) return;
        try {
          const me = await api.me();
          if (ignore) return;
          setSession({
            user: me.user,
            workspace: me.workspace,
            role: me.role,
          });
        } catch {
          // Session refresh is best-effort; setup state still applies.
        }
        if (ignore || !next) return;
        setIdentityEpoch((n) => n + 1);
        setState(next);
        router.replace(setupStartOverHref());
      } catch (err) {
        if (ignore) return;
        setError(isApiError(err) ? err.message : 'לא ניתן להתחיל מחדש.');
      } finally {
        setIsSubmitting(false);
      }
    })();
    return () => {
      ignore = true;
    };
  }, [pathname, state, isLoading, router, setSession]);

  // Keep the URL in sync with the server-authoritative setup step.
  useEffect(() => {
    if (!state) return;

    const step = resolveSetupStepId(state.step);

    // Guests never see identity / start-over.
    if (state.setup.guest && (step === 'welcome' || isSetupStartOverPath(pathname))) {
      router.replace(setupStepHref('business_discovery'));
      return;
    }

    // While start-over is still resetting into manual welcome, don't yank the URL.
    const awaitingManualWelcome =
      isSetupStartOverPath(pathname) &&
      !state.setup.identityComplete &&
      (step !== 'welcome' || state.setup.identityMode !== 'manual');

    if (awaitingManualWelcome) {
      return;
    }

    const href = setupHrefForState(step, state.setup);
    if (pathname !== href && !hasLandingBootstrap(searchParams)) {
      router.replace(href);
    }
  }, [state, pathname, router, searchParams]);

  // Guests who somehow land on connections/ready must authenticate first.
  useEffect(() => {
    // Don't bounce while a marketing re-entry is still bootstrapping a new guest.
    if (hasLandingBootstrap(searchParams)) return;
    if (!state?.setup.guest) return;
    const step = resolveSetupStepId(state.step);
    if (step !== 'connections' && step !== 'ready') return;
    void beginGuestAuthHandoff();
  }, [state, searchParams]);

  async function beginGuestAuthHandoff() {
    try {
      let claim = readGuestClaim();
      if (!claim?.claimSecret) {
        const secret = await api.getGuestClaimSecret();
        claim = secret;
        storeGuestClaim(secret);
      } else {
        storeGuestClaim(claim);
      }
    } catch {
      // Claim cookie may already be set from bootstrap.
    }
    // Drop guest access + refresh so returning from marketing cannot revive
    // this session and bounce the next search into signup.
    await api.logout().catch(() => undefined);
    clearToken();
    const next = encodeURIComponent(setupStepHref('connections'));
    window.location.assign(
      `${ROUTES.register}?next=${next}&guestClaim=1`,
    );
  }

  function applyState(next: SetupStateResponse | null) {
    if (!next) return null;
    setState(next);
    router.replace(
      setupHrefForState(resolveSetupStepId(next.step), next.setup),
    );
    return next;
  }

  async function advance(
    step: SetupStepId,
    data?: SetupStateResponse['setup'],
  ) {
    setIsSubmitting(true);
    setError(null);
    try {
      const next = await api.advanceSetupStep({ step, data });
      if (step === 'business_understanding' && (state?.setup.guest || next.setup.guest)) {
        await beginGuestAuthHandoff();
        return null;
      }
      return applyState(next);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'לא ניתן לשמור.');
      return null;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function saveIdentity(payload: {
    businessName: string;
    workspaceName: string;
    slug: string;
    websiteUrl?: string;
  }) {
    setIsSubmitting(true);
    setError(null);
    try {
      const next = await api.saveSetupIdentity(payload);
      return applyState(next);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'לא ניתן לשמור את הזהות.');
      return null;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function restartDiscovery() {
    setIsSubmitting(true);
    setError(null);
    try {
      const next = await api.restartDiscovery();
      return applyState(next);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'לא ניתן לחזור לשלב הקודם.');
      return null;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function goBack(fromStep: SetupStepId) {
    setIsSubmitting(true);
    setError(null);
    try {
      const next = await api.goBackSetup(fromStep);
      return applyState(next);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'לא ניתן לחזור אחורה.');
      return null;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function startOver() {
    if (state?.setup.guest) return null;
    setIsSubmitting(true);
    setError(null);
    // Drop any in-flight getSetup() so it cannot overwrite the reset.
    loadGeneration.current += 1;
    try {
      const next = await api.startOverSetup();
      try {
        const me = await api.me();
        setSession({
          user: me.user,
          workspace: me.workspace,
          role: me.role,
        });
      } catch {
        // Session refresh is best-effort; setup state still applies.
      }
      if (!next) return null;
      setIdentityEpoch((n) => n + 1);
      setState(next);
      router.replace(setupStartOverHref());
      return next;
    } catch (err) {
      setError(isApiError(err) ? err.message : 'לא ניתן להתחיל מחדש.');
      return null;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function retryDiscovery(websiteUrl: string) {
    setIsSubmitting(true);
    setError(null);
    try {
      const next = await api.discoverWebsite(websiteUrl);
      return applyState(next);
    } catch (err) {
      setError(
        isApiError(err)
          ? err.message
          : 'הגילוי נכשל. ודאו שה-API פועל (localhost:3333).',
      );
      return null;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleComplete() {
    setIsSubmitting(true);
    try {
      await api.completeSetup();
      clearGuestClaim();
      const me = await api.me();
      setSession({
        user: me.user,
        workspace: me.workspace,
        role: me.role,
      });
      router.replace(ROUTES.dashboard);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'לא ניתן להשלים.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const [marketingReturnHref, setMarketingReturnHref] = useState<string | null>(
    null,
  );
  const isGuestBootstrap = hasLandingBootstrap(searchParams);
  const isGuestSession = Boolean(state?.setup.guest);
  const useGuestStepper = isGuestSession || isGuestBootstrap;

  useEffect(() => {
    if (!useGuestStepper) {
      setMarketingReturnHref(null);
      return;
    }
    const fromQuery = searchParams.get('returnTo');
    if (fromQuery?.trim()) {
      const resolved = resolveMarketingReturnUrl(fromQuery);
      storeGuestReturnTo(resolved);
      setMarketingReturnHref(resolved);
      return;
    }
    setMarketingReturnHref(readGuestReturnTo());
  }, [useGuestStepper, searchParams]);

  function leaveGuestToMarketing() {
    clearGuestClaim();
    clearGuestReturnTo();
    void api.logout().catch(() => undefined);
    clearToken();
  }

  function frame(activeStepId: string, children: ReactNode) {
    const stepperActiveId = useGuestStepper
      ? guestStepperActiveId(activeStepId)
      : activeStepId;
    const brand =
      SETUP_BRAND_COPY[stepperActiveId] ?? SETUP_BRAND_COPY.welcome;
    return (
      <SetupFrame
        steps={useGuestStepper ? GUEST_STEPPER_STEPS : SETUP_STEPPER_STEPS}
        activeStepId={stepperActiveId}
        brandTitle={brand.title}
        brandSubtitle={brand.subtitle}
        onStartOver={isGuestSession ? undefined : () => void startOver()}
        startOverDisabled={isSubmitting || isLoading || isGuestSession}
        hideWorkspaceSelect={isGuestSession || isGuestBootstrap}
        marketingReturnHref={marketingReturnHref}
        onMarketingReturn={
          marketingReturnHref ? leaveGuestToMarketing : undefined
        }
      >
        {children}
      </SetupFrame>
    );
  }

  if (isLoading) {
    return frame(
      'business_discovery',
      <SetupShell centered>
        <p className="text-center text-sm text-muted-foreground">טוען…</p>
      </SetupShell>,
    );
  }

  if (guestLinkFallback && !state) {
    return frame(
      'business_discovery',
      <SetupShell centered>
        <div className="mx-auto w-full max-w-md space-y-3 text-start">
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <BusinessLinkForm
            onPasteLink={startGuestFromLink}
            onRefresh={noopRefresh}
          />
        </div>
      </SetupShell>,
    );
  }

  if (error && !state) {
    return frame(
      'business_discovery',
      <SetupShell centered>
        <p className="text-center text-sm text-destructive">{error}</p>
      </SetupShell>,
    );
  }

  if (!state) {
    return frame(
      'business_discovery',
      <SetupShell centered>
        <p className="text-center text-sm text-muted-foreground">
          לא ניתן לטעון את ההגדרה.
        </p>
      </SetupShell>,
    );
  }

  const step = resolveSetupStepId(state.step);

  // Guests who somehow land on connections/ready must authenticate first.
  if (
    state.setup.guest &&
    (step === 'connections' || step === 'ready')
  ) {
    return frame(
      'identity',
      <SetupShell centered>
        <p className="text-center text-sm text-muted-foreground">
          מעבירים להרשמה…
        </p>
      </SetupShell>,
    );
  }

  const screenProps = {
    state,
    error,
    isSubmitting,
    advance,
    onRefresh: load,
    restartDiscovery,
    retryDiscovery,
    goBack,
  };

  switch (step) {
    case 'welcome':
      if (state.setup.guest) {
        return frame(
          'business_discovery',
          <BusinessDiscoveryScreen {...screenProps} />,
        );
      }
      return frame(
        'welcome',
        <IdentityScreen
          key={`identity-${state.workspace.id}-${identityEpoch}-${state.setup.identityMode ?? 'email'}-${state.workspace.slug}`}
          {...screenProps}
          onIdentitySaved={async (payload) => {
            await saveIdentity(payload);
          }}
        />,
      );
    case 'business_discovery':
      return frame(
        'business_discovery',
        <BusinessDiscoveryScreen {...screenProps} />,
      );
    case 'business_understanding':
      return frame(
        'business_understanding',
        <BusinessUnderstandingScreen {...screenProps} />,
      );
    case 'connections':
      return frame('connections', <ConnectionsScreen {...screenProps} />);
    case 'ready':
      return frame(
        'ready',
        <ReadyScreen
          {...screenProps}
          onComplete={() => void handleComplete()}
        />,
      );
    default:
      return frame(
        'welcome',
        <SetupShell centered>
          <p className="text-center text-sm text-muted-foreground">
            שלב לא מוכר ({String(state.step)}).{' '}
            <button
              type="button"
              className="underline"
              onClick={() => void load()}
            >
              נסו שוב
            </button>
          </p>
        </SetupShell>,
      );
  }
}

export type SetupScreenProps = {
  state: SetupStateResponse;
  error: string | null;
  isSubmitting: boolean;
  advance: (
    step: SetupStepId,
    data?: SetupStateResponse['setup'],
  ) => Promise<SetupStateResponse | null>;
  onRefresh: () => Promise<void>;
  restartDiscovery: () => Promise<SetupStateResponse | null>;
  retryDiscovery: (websiteUrl: string) => Promise<SetupStateResponse | null>;
  goBack: (fromStep: SetupStepId) => Promise<SetupStateResponse | null>;
};
