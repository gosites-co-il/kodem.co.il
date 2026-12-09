'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { SetupStateResponse } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';
import { api, isApiError } from '../../../lib/api';
import { SetupHeadline, SetupShell } from '../setup-shell';
import {
  BusinessCandidateCard,
  BusinessCandidateCardSkeleton,
} from './business-candidate-card';

const RUNNING_LINES = [
  'בודקים בגוגל',
  'מחפשים באינסטגרם',
  'בודקים בפייסבוק',
  'מחפשים בגוגל מפות',
  'מאמתים קישורים',
] as const;

const RATE_LIMITED_MESSAGE =
  'יותר מדי חיפושים. אפשר להדביק לינק לאתר או לרשת במקום.';
const NOT_FOUND_SUBTITLE = 'אפשר להדביק לינק לאתר או לרשת, או לחפש שוב עם עיר';

export function BusinessSearchPanel({
  state,
  onRefresh,
  onPasteLink,
}: {
  state: SetupStateResponse;
  onRefresh: () => Promise<void>;
  onPasteLink: (url: string) => void;
}) {
  const search = state.setup.businessSearch;
  const [selecting, setSelecting] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRefine, setShowRefine] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [hint, setHint] = useState(search?.hint ?? '');
  const [link, setLink] = useState('');
  const [lineIndex, setLineIndex] = useState(0);
  /** Search (by startedAt) that already had its single candidate auto-selected. */
  const autoSelectedFor = useRef<string | null>(null);

  const status = search?.status;
  const candidates = search?.candidates ?? [];
  const singleCandidateId =
    status === 'done' && candidates.length === 1 ? candidates[0].id : null;
  // A single candidate is auto-selected; keep the loading UI unless that failed.
  const showRunning =
    status === 'running' || selecting || (!!singleCandidateId && !error);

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

  async function searchAgain() {
    if (!search) return;
    setSearching(true);
    setError(null);
    try {
      await api.searchBusiness(search.query, hint.trim() || undefined);
      setShowRefine(false);
      await onRefresh();
    } catch (err) {
      setError(
        isApiError(err) && err.status === 429
          ? RATE_LIMITED_MESSAGE
          : isApiError(err)
            ? err.message
            : 'החיפוש נכשל. נסו שוב.',
      );
    } finally {
      setSearching(false);
    }
  }

  function submitLink() {
    const trimmed = link.trim();
    if (!trimmed) return;
    onPasteLink(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  }

  if (!search) return null;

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

  const hintSearch = (
    <form
      className="space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        void searchAgain();
      }}
    >
      <Label htmlFor="business-search-hint">עיר או תחום</Label>
      <div className="flex gap-2">
        <Input
          id="business-search-hint"
          value={hint}
          onChange={(e) => setHint(e.target.value)}
        />
        <Button type="submit" disabled={searching || !hint.trim()}>
          {searching ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : null}
          חפשו שוב
        </Button>
      </div>
    </form>
  );

  const linkInput = (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submitLink();
      }}
    >
      <Input
        dir="ltr"
        className="text-start"
        value={link}
        onChange={(e) => setLink(e.target.value)}
        placeholder="https://instagram.com/..."
        aria-label="לינק לאתר או לרשת"
      />
      <Button type="submit" variant="outline" disabled={!link.trim()}>
        המשך
      </Button>
    </form>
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
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <button
              type="button"
              className="font-medium text-foreground underline-offset-4 hover:underline"
              onClick={() => setShowRefine((v) => !v)}
            >
              אף אחד מאלה
            </button>
            <button
              type="button"
              className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              onClick={() => setShowLink((v) => !v)}
            >
              או הדביקו לינק
            </button>
          </div>
          {showRefine ? hintSearch : null}
          {showLink ? linkInput : null}
        </div>
      </SetupShell>
    );
  }

  const rateLimited = search.failure === 'rate_limited';
  return (
    <SetupShell centered={false}>
      <SetupHeadline
        compact
        title="לא מצאנו את העסק"
        subtitle={rateLimited ? RATE_LIMITED_MESSAGE : NOT_FOUND_SUBTITLE}
      />
      <div className="space-y-4 text-start">
        {linkInput}
        {rateLimited ? null : hintSearch}
        {errorLine}
      </div>
    </SetupShell>
  );
}
