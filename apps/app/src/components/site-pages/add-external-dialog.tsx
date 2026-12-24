'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@kodem/design-system/components/ui/button';
import { Checkbox } from '@kodem/design-system/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@kodem/design-system/components/ui/dialog';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';
import { api, isApiError } from '../../lib/api';

/** Adds one page from another site, and crawls it. */
export function AddExternalDialog({
  open,
  onOpenChange,
  onStarted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: () => void;
}) {
  const [url, setUrl] = useState('');
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const working = useRef(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      const { source } = await api.addSiteSource({ url, rightsConfirmed });
      await api.startSiteCrawl({
        sourceId: source.id,
        urls: [source.baseUrl],
        mode: 'replace',
        idempotencyKey: crypto.randomUUID(),
      });
      onStarted();
    } catch (err) {
      setError(isApiError(err) ? err.message : 'הוספת הדף נכשלה. נסו שוב.');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="[&>button:last-child]:left-4 [&>button:last-child]:right-auto">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>הוספת דף מאתר אחר</DialogTitle>
          <DialogDescription>למשל דף נחיתה או עמוד העסק באתר אחר. דף מהאתר שלכם מוסיפים בסריקת האתר.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <div className="space-y-2">
            <Label htmlFor="external-page-url">כתובת הדף</Label>
            <Input id="external-page-url" dir="ltr" value={url} disabled={busy} onChange={(event) => setUrl(event.target.value)} />
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id="external-page-rights"
              checked={rightsConfirmed}
              disabled={busy}
              onCheckedChange={(checked) => setRightsConfirmed(checked === true)}
            />
            <Label htmlFor="external-page-rights" className="leading-5">
              התוכן שלי, או שיש לי רשות להשתמש בו
            </Label>
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={busy || !url.trim() || !rightsConfirmed}>
              הוספה וסריקה
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
