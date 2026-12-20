'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { SetupStateResponse } from '@kodem/contracts';
import { api, isApiError } from '../../../lib/api';
import { SetupHeadline, SetupShell } from '../setup-shell';
import {
  BusinessCandidateCard,
  BusinessCandidateCardSkeleton,
} from './business-candidate-card';
import { BusinessNameForm } from './business-name-form';

const RUNNING_LINES = [
  'בודקים בגוגל',
  'מחפשים באינסטגרם',
  'בודקים בפייסבוק',
  'מחפשים בגוגל מפות',
  'מאמתים קישורים',
] as const;

export function BusinessSearchPanel({
  state,
  onRefresh,
}: {
  state: SetupStateResponse;
  onRefresh: () => Promise<void>;
}) {
  const search = state.setup.businessSearch;
  const [selecting, setSelecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRefine, setShowRefine] = useState(false);
  const [lineIndex, setLineIndex] = useState(0);
  /** Search (by startedAt) that already had its single candidate auto-selected. */
  const autoSelectedFor = useRef<string | null>(null);

  const status = search?.status;
  const candidates = search?.candidates ?? [];
  const singleCandidateId =
    status === 'done' && candidates.length === 1 ? candidates[0].id : null;
  // A single candidate is auto-selected; keep the choosing UI unless that failed.
  const showChoosing = selecting || (!!singleCandidateId && !error);
  const showRunning = status === 'running' && !showChoosing;

  useEffect(() => {
    if (!showRunning) return;
    const timer = setInterval(
      () => setLineIndex((i) => (i + 1) % RUNNING_LINES.length),
      2000,
    );
    return () => clearInterval(timer);
  }, [showRunning]);

  useEffect(() => {
    if (status !== 'running') return;
    const timer = setInterval(() => void onRefresh(), 1500);
    return () => clearInterval(timer);
  }, [status, onRefresh]);

  const select = useCallback(
    async (candidateId: string) => {
      setSelecting(true);
      setError(null);
      try {
        await api.selectBusinessCandidate(candidateId);
        await onRefresh();
      } catch (err) {
        setError(
          isApiError(err) ? err.message : 'לא ניתן לבחור את העסק. נסו שוב.',
        );
        await onRefresh().catch(() => undefined);
      } finally {
        setSelecting(false);
      }
    },
    [onRefresh],
  );

  // Exactly one candidate → choose it for the guest, once per search.
  useEffect(() => {
    if (!singleCandidateId || !search) return;
    if (autoSelectedFor.current === search.startedAt) return;
    autoSelectedFor.current = search.startedAt;
    void select(singleCandidateId);
  }, [singleCandidateId, search, select]);

  if (!search) return null;

  if (showChoosing) {
    return (
      <SetupShell centered={false}>
        <SetupHeadline compact title="בוחרים…" />
        <div className="space-y-3" aria-busy>
          <BusinessCandidateCardSkeleton />
        </div>
      </SetupShell>
    );
  }

  if (showRunning) {
    return (
      <SetupShell centered={false}>
        <SetupHeadline compact title={`מחפשים את ${search.query} ברשת…`} />
        <p
          className="mb-4 flex items-center gap-2 text-sm text-muted-foreground"
          aria-live="polite"
        >
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
          {RUNNING_LINES[lineIndex]}
        </p>
        <div className="space-y-3" aria-busy>
          <BusinessCandidateCardSkeleton />
          <BusinessCandidateCardSkeleton />
          <BusinessCandidateCardSkeleton />
        </div>
      </SetupShell>
    );
  }

  const nameSearch = (
    <BusinessNameForm
      initialName={search.query}
      guest={state.setup.guest}
      onSearch={async (name) => {
        await api.searchBusiness(name);
        setShowRefine(false);
        setError(null);
        await onRefresh();
      }}
    />
  );

  const errorLine = error ? (
    <p className="text-sm text-destructive">{error}</p>
  ) : null;

  if (candidates.length >= 2 || (singleCandidateId && error)) {
    return (
      <SetupShell centered={false}>
        <SetupHeadline compact title="איזה מהם אתם?" />
        <div className="space-y-3">
          {candidates.map((candidate) => (
            <BusinessCandidateCard
              key={candidate.id}
              candidate={candidate}
              disabled={selecting}
              onSelect={(id) => void select(id)}
            />
          ))}
        </div>
        <div className="mt-5 space-y-3 text-start">
          {errorLine}
          <button
            type="button"
            className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
            aria-expanded={showRefine}
            onClick={() => setShowRefine((v) => !v)}
          >
            אף אחד מאלה
          </button>
          {showRefine ? nameSearch : null}
        </div>
      </SetupShell>
    );
  }

  return (
    <SetupShell centered={false}>
      <SetupHeadline
        compact
        title={status === 'failed' ? 'החיפוש לא הושלם' : 'לא מצאנו את העסק'}
        subtitle={
          search.failure === 'rate_limited'
            ? 'הגעתם למגבלת החיפושים. נסו שוב מאוחר יותר.'
            : search.failure === 'not_configured'
              ? 'החיפוש לפי שם אינו זמין כרגע. נסו שוב מאוחר יותר.'
              : status === 'failed'
                ? 'אירעה תקלה בחיפוש. אפשר לנסות שוב.'
                : 'בדקו את האיות או נסו שם נוסף של העסק.'
        }
      />
      <div className="space-y-4 text-start">
        {nameSearch}
        {errorLine}
      </div>
    </SetupShell>
  );
}
