'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { AdminBusinessProfile } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { Status } from '@kodem/design-system/components/ui/status';
import { ActivitySection } from '../../../../../components/admin/business-profile/activity-section';
import { attentionItems } from '../../../../../components/admin/business-profile/attention';
import { BillingSection } from '../../../../../components/admin/business-profile/billing-section';
import {
  AuditSection,
  BusinessSection,
  CustomerSection,
  OwnedWorkspacesSection,
  SetupSection,
  SubscriptionSection,
} from '../../../../../components/admin/business-profile/details-sections';
import { MembersSection } from '../../../../../components/admin/business-profile/members-section';
import { formatDate } from '../../../../../components/admin/format';
import { ONBOARDING_LABELS, WORKSPACE_STATUS } from '../../../../../components/admin/labels';
import { useImpersonateWorkspace } from '../../../../../components/admin/use-impersonate-workspace';
import { api, isApiError } from '../../../../../lib/api';
import { ROUTES } from '../../../../../lib/constants';

export default function AdminBusinessProfilePage() {
  const { id: workspaceId } = useParams<{ id: string }>();
  const impersonate = useImpersonateWorkspace();
  const [profile, setProfile] = useState<AdminBusinessProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setProfile(await api.adminBusinessProfile(workspaceId));
  }, [workspaceId]);

  const run = useCallback(async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(isApiError(err) ? err.message : failure);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void run(load, 'טעינת הפרופיל נכשלה').finally(() => setLoading(false));
  }, [load, run]);

  const attention = profile ? attentionItems(profile) : [];

  return (
    <div className="space-y-6">
      <Button type="button" variant="outline" size="sm" asChild>
        <Link href={ROUTES.adminWorkspaces}>חזרה לסביבות</Link>
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {loading ? <p className="text-sm text-muted-foreground">טוען…</p> : null}
      {profile ? (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="break-words text-xl font-semibold">{profile.workspace.name}</h2>
                <Status {...WORKSPACE_STATUS[profile.workspace.status]} />
              </div>
              <p className="text-sm text-muted-foreground">
                <bdi>{profile.workspace.slug}</bdi> · נוצרה ב-
                {formatDate(String(profile.workspace.createdAt))} ·{' '}
                {ONBOARDING_LABELS[profile.workspace.onboardingStatus]}
              </p>
            </div>
            <Button
              type="button"
              disabled={busy || profile.workspace.status === 'deactivated'}
              onClick={() => void run(() => impersonate(workspaceId), 'הכניסה לסביבה נכשלה')}
            >
              כניסה לסביבה
            </Button>
          </div>

          {attention.length > 0 ? (
            <section
              aria-labelledby="profile-attention"
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm"
            >
              <h3 id="profile-attention" className="font-semibold">
                דורש תשומת לב
              </h3>
              <ul className="mt-2 list-disc space-y-1 ps-5">
                {attention.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
            <div className="grid min-w-0 gap-6">
              <ActivitySection stats={profile.stats} />
              <BillingSection
                workspaceId={workspaceId}
                billing={profile.billing}
                onChange={setProfile}
              />
              <OwnedWorkspacesSection profile={profile} />
              <MembersSection
                profile={profile}
                busy={busy}
                onRoleChange={(userId, role) =>
                  void run(async () => {
                    await api.adminUpdateMemberRole(workspaceId, userId, role);
                    await load();
                  }, 'שינוי התפקיד נכשל')
                }
              />
            </div>
            <div className="grid min-w-0 gap-6">
              <BusinessSection profile={profile} />
              <CustomerSection profile={profile} />
              <SubscriptionSection
                profile={profile}
                busy={busy}
                onPlanChange={(planId) =>
                  void run(async () => {
                    await api.adminSetWorkspacePlan(workspaceId, planId);
                    await load();
                  }, 'עדכון התוכנית נכשל')
                }
              />
              <SetupSection profile={profile} />
              <AuditSection profile={profile} />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
