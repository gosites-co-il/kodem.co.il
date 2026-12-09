'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@kodem/design-system/components/ui/button';
import { Input } from '@kodem/design-system/components/ui/input';
import { isApiError } from '../../../lib/api';

const LINK_FAILED_MESSAGE = 'לא הצלחנו לטעון את הלינק. נסו שוב.';

/** API errors are shown only when already in Hebrew; raw server text gets the fallback. */
function linkErrorMessage(err: unknown): string {
  if (isApiError(err) && /[\u0590-\u05FF]/.test(err.message)) {
    return err.message;
  }
  return LINK_FAILED_MESSAGE;
}

/**
 * "Paste a link instead" for the business search panel. Owns its pending state
 * and error; polls while the request runs so the screen switches to the form
 * as soon as the server has dismissed the search.
 */
export function BusinessLinkForm({
  onPasteLink,
  onRefresh,
}: {
  onPasteLink: (url: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const [link, setLink] = useState('');
  const [pasting, setPasting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!pasting) return;
    const timer = setInterval(() => void onRefresh(), 1500);
    return () => clearInterval(timer);
  }, [pasting, onRefresh]);

  async function submit() {
    const trimmed = link.trim();
    if (!trimmed || pasting) return;
    const url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    setPasting(true);
    setError(null);
    try {
      await onPasteLink(url);
    } catch (err) {
      setError(linkErrorMessage(err));
    } finally {
      setPasting(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Input
          dir="ltr"
          className="text-start"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://instagram.com/..."
          aria-label="לינק לאתר או לרשת"
          disabled={pasting}
        />
        <Button
          type="submit"
          variant="outline"
          disabled={pasting || !link.trim()}
        >
          {pasting ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : null}
          {pasting ? 'מעדכנים…' : 'המשך'}
        </Button>
      </form>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
