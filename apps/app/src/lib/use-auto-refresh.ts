'use client';

import { useEffect, useRef } from 'react';

/**
 * Run `refresh` every `everyMs` while the tab is visible, and at once when the
 * person comes back to it. Runs never overlap.
 */
export function useAutoRefresh(refresh: () => Promise<void>, everyMs: number): void {
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  });

  useEffect(() => {
    let running = false;
    async function run() {
      if (running || document.visibilityState !== 'visible') return;
      running = true;
      try {
        await latest.current();
      } catch {
        // The next run tries again.
      } finally {
        running = false;
      }
    }
    const onVisible = () => void run();
    const timer = setInterval(() => void run(), everyMs);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [everyMs]);
}
