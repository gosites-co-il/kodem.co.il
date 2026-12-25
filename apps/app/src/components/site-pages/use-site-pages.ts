'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SitePagesView } from '@kodem/contracts';
import { api, isApiError } from '../../lib/api';
import { isAnalyzing, isCrawling, isWaiting } from './crawl-status';

const POLL_MS = 2000;

/** The pages screen's data, kept fresh while a crawl runs. */
export function useSitePages() {
  const [view, setView] = useState<SitePagesView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setView(await api.getSitePages());
      setError(null);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'לא הצלחנו לטעון את דפי האתר. נסו שוב.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const active = view?.sources.some((source) => isWaiting(source) || isCrawling(source.crawl) || isAnalyzing(source.crawl)) ?? false;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [active, load]);

  return { view, error, setError, load };
}
