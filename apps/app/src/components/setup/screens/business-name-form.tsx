'use client';

import { useState } from 'react';
import { BUSINESS_SEARCH_NAME_PATTERN } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';
import { isApiError } from '../../../lib/api';
import { ROUTES } from '../../../lib/constants';
import { setupStepHref } from '../../../lib/setup/routes';

export function BusinessNameForm({
  initialName,
  onSearch,
  guest = false,
}: {
  initialName: string;
  onSearch: (businessName: string) => Promise<void>;
  guest?: boolean;
}) {
  const [name, setName] = useState(initialName);
  const [pending, setPending] = useState(false);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const searchHref = `${setupStepHref('business_discovery')}?${new URLSearchParams({ businessName: name.trim() })}`;

  async function submit() {
    if (pending || !name.trim()) return;
    setPending(true);
    setErrorStatus(null);
    try {
      await onSearch(name.trim());
    } catch (err) {
      setErrorStatus(isApiError(err) ? err.status : 0);
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Label htmlFor="business-search-name">שם העסק</Label>
      <div className="flex gap-2">
        <Input
          id="business-search-name"
          name="businessName"
          dir="auto"
          autoComplete="organization"
          required
          maxLength={80}
          pattern={BUSINESS_SEARCH_NAME_PATTERN}
          title="יש להזין שם עסק, לא כתובת אתר."
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setErrorStatus(null);
          }}
          disabled={pending}
        />
        <Button type="submit" disabled={pending || !name.trim()}>
          {pending ? 'מחפשים…' : 'חיפוש העסק'}
        </Button>
      </div>
      {errorStatus === 401 ? (
        <p role="alert" className="text-sm">
          פג תוקף החיבור.{' '}
          <a
            className="underline"
            href={guest ? searchHref : `${ROUTES.login}?${new URLSearchParams({ next: searchHref })}`}
          >
            {guest ? 'התחילו חיפוש חדש' : 'התחברו מחדש'}
          </a>
        </p>
      ) : errorStatus !== null && (
        <p role="alert" className="text-sm text-destructive">
          {errorStatus === 429
            ? 'הגעתם למגבלת החיפושים. נסו שוב מאוחר יותר.'
            : 'החיפוש לא הושלם. נסו שוב.'}
        </p>
      )}
    </form>
  );
}
