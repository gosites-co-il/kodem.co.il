'use client';

import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@kodem/design-system/components/ui/alert-dialog';
import { Button } from '@kodem/design-system/components/ui/button';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';
import { isApiError } from '../../lib/api';

const CODE_LENGTH = 6;

function createCode(): string {
  const digits = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(digits, (value) => value % 10).join('');
}

/** Delete button + dialog that unlocks only after the shown code is typed. */
export function DeleteWorkspaceDialog({
  workspaceName,
  onDelete,
}: {
  workspaceName: string;
  onDelete: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matches = code !== '' && typed === code;

  function openDialog() {
    setCode(createCode());
    setTyped('');
    setError(null);
    setOpen(true);
  }

  async function handleDelete() {
    if (!matches || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await onDelete();
      setOpen(false);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'מחיקת הסביבה נכשלה');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <Button variant="destructive" onClick={openDialog}>
        מחיקת הסביבה
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(next) => (!next && !deleting ? setOpen(false) : undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader className="text-start sm:text-start">
            <AlertDialogTitle>למחוק את הסביבה {workspaceName}?</AlertDialogTitle>
            <AlertDialogDescription>
              כל נתוני הסביבה יימחקו לצמיתות, כולל אנשי קשר, לידים, שיחות,
              משימות וחיבורים. כל החברים יאבדו גישה, ואי אפשר לשחזר.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void handleDelete();
            }}
          >
            <Label htmlFor="delete-workspace-code">
              כדי לאשר, הקלידו את הקוד{' '}
              <span dir="ltr" className="font-mono font-bold tracking-widest">
                {code}
              </span>
            </Label>
            <Input
              id="delete-workspace-code"
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              maxLength={CODE_LENGTH}
              value={typed}
              disabled={deleting}
              onChange={(event) => setTyped(event.target.value.trim())}
            />
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </form>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={deleting}>ביטול</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={!matches || deleting}
              onClick={(event) => {
                event.preventDefault();
                void handleDelete();
              }}
            >
              {deleting ? 'מוחק...' : 'מחיקת הסביבה'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
