'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@kodem/design-system/components/ui/button';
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

/** Connect a Telegram bot: the owner pastes the token BotFather gave them. */
export function TelegramConnectDialog({
  open,
  onOpenChange,
  onConnected,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConnected: (message: string) => void;
}) {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!token.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.connectTelegram(token.trim());
      setToken('');
      onOpenChange(false);
      onConnected(result.message ?? 'Telegram חובר');
    } catch (err) {
      setError(isApiError(err) ? err.message : 'חיבור Telegram נכשל');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="text-start">
          <DialogTitle>חיבור בוט Telegram</DialogTitle>
          <DialogDescription>
            הלקוחות כותבים לבוט של העסק, והסוכן עונה להם מהידע על העסק.
          </DialogDescription>
        </DialogHeader>
        <ol className="list-decimal space-y-1.5 ps-5 text-sm leading-6 text-muted-foreground">
          <li>
            פתחו ב-Telegram את{' '}
            <a
              href="https://t.me/BotFather"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-foreground underline underline-offset-4"
            >
              @BotFather
            </a>{' '}
            ושלחו <span dir="ltr">/newbot</span>.
          </li>
          <li>בחרו שם לבוט ושם משתמש שמסתיים ב-bot.</li>
          <li>העתיקו את הטוקן ש-BotFather שולח והדביקו אותו כאן.</li>
        </ol>
        <form className="space-y-4" onSubmit={submit}>
          <div className="space-y-2">
            <Label htmlFor="telegram-token">טוקן הבוט</Label>
            <Input
              id="telegram-token"
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              value={token}
              placeholder="123456789:AA..."
              onChange={(event) => setToken(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">הטוקן נשמר מוצפן ומשמש רק לשליחה וקבלה של הודעות.</p>
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              ביטול
            </Button>
            <Button type="submit" disabled={busy || !token.trim()}>
              {busy ? 'מחבר…' : 'חיבור'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
