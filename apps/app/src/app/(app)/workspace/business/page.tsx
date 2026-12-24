'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { BusinessDetails, BusinessKnowledge, BusinessRecordView, PendingFact } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { api, isApiError } from '../../../../lib/api';
import { ROUTES } from '../../../../lib/constants';
import { can } from '../../../../lib/auth/permissions';
import { useAuth } from '../../../../providers/auth-provider';
import { BusinessDetailsForm } from '../../../../components/business/business-details-form';
import { BusinessSections } from '../../../../components/business/business-sections';
import { KnowledgeReview } from '../../../../components/setup/knowledge/knowledge-review';

function updatedJustNow(syncedAt?: string): boolean {
  if (!syncedAt) return false;
  const at = new Date(syncedAt).getTime();
  return Number.isFinite(at) && Date.now() - at < 2 * 60 * 1000;
}

function statusLabel(record: BusinessRecordView, syncing: boolean): string {
  if (syncing) return 'מסנכרן';
  if (record.crawling) return 'אוספים נתונים מהאתר';
  if (record.syncMessage) return record.syncMessage;
  if (record.syncStatus === 'success' && updatedJustNow(record.syncedAt)) return 'עודכן עכשיו';
  return '';
}

export default function BusinessProfilePage() {
  const [record, setRecord] = useState<BusinessRecordView | null>(null);
  const { role } = useAuth();
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api.getBusinessRecord();
      setRecord(next);
      setError(null);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'לא הצלחנו לטעון את הפרופיל.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!record?.crawling) return;
    const timer = setInterval(() => {
      void load();
    }, 2000);
    return () => clearInterval(timer);
  }, [record?.crawling, load]);

  async function refresh() {
    setSyncing(true);
    setError(null);
    try {
      const next = await api.refreshBusinessRecord();
      setRecord(next);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'הסנכרון נכשל. המידע הקיים נשמר.');
    } finally {
      setSyncing(false);
    }
  }

  async function save(edit: { details?: BusinessDetails; knowledge?: BusinessKnowledge; approve?: PendingFact[] }) {
    if (!record) return;
    setSaving(true);
    setError(null);
    try {
      setRecord(await api.saveBusinessRecord({ revision: record.revision, ...edit }));
      if (edit.details) setEditingDetails(false);
    } catch (err) {
      const message = isApiError(err) ? err.message : 'השמירה נכשלה. נסו שוב.';
      // Someone else, or a sync, saved first: show what is stored now.
      if (isApiError(err) && err.status === 409 && !edit.details) await load();
      setError(message);
    } finally {
      setSaving(false);
    }
  }

  const canEdit = Boolean(record?.revision) && can(role, 'workspace.settings.update');
  const pendingDetails = (record?.pending ?? []).filter((fact) => fact.id.startsWith('details:'));
  const note = record ? statusLabel(record, syncing) : '';

  return (
    <main className="mx-auto max-w-3xl space-y-8 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {note ? <p className="me-auto text-sm text-muted-foreground">{note}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" asChild>
            <Link href={ROUTES.workspaceBusinessPages}>דפי האתר</Link>
          </Button>
          <Button type="button" variant="outline" asChild>
            <Link href={ROUTES.workspaceBusinessTry}>בדיקת אתר</Link>
          </Button>
          <Button type="button" onClick={() => void refresh()} disabled={syncing || saving || editingDetails}>
            סנכרון חיבורים
          </Button>
        </div>
      </div>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {!record ? (
        <p className="text-sm">טוען…</p>
      ) : editingDetails && record.details ? (
        <BusinessDetailsForm
          details={record.details}
          saving={saving}
          onSave={(details) => void save({ details })}
          onCancel={() => setEditingDetails(false)}
        />
      ) : (
        <div className="space-y-4">
          <BusinessSections record={record} />
          {canEdit ? (
            <div className="flex flex-wrap gap-2">
              {pendingDetails.length > 0 ? (
                <Button type="button" disabled={saving || syncing} onClick={() => void save({ approve: pendingDetails })}>
                  אישור הפרטים
                </Button>
              ) : null}
              <Button type="button" variant="outline" disabled={saving || syncing} onClick={() => setEditingDetails(true)}>
                עריכת הפרטים
              </Button>
            </div>
          ) : null}
        </div>
      )}
      {record?.revision ? (
        <section className="space-y-3" aria-busy={saving}>
          <h2 className="text-lg font-semibold">מה הסוכן יודע</h2>
          <KnowledgeReview
            knowledge={record.knowledge}
            onChange={(knowledge) => void save({ knowledge })}
            disabled={saving || syncing || editingDetails}
            mode={canEdit ? 'edit' : 'view'}
            otherPending={pendingDetails.length}
            onApproveAll={() => void save({ approve: record.pending })}
          />
        </section>
      ) : null}
    </main>
  );
}
