'use client';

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
import type { Lead } from '../../../lib/crm';

export function DeleteLeadDialog({
  lead,
  deleting,
  onCancel,
  onConfirm,
}: {
  lead: Lead | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={Boolean(lead)} onOpenChange={(open) => (!open ? onCancel() : undefined)}>
      <AlertDialogContent>
        <AlertDialogHeader className="text-start">
          <AlertDialogTitle>למחוק את הליד {lead?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            הליד יימחק לצמיתות ואי אפשר לשחזר אותו. השיחות, המשימות ואיש הקשר שלו יישארו, בלי קישור לליד.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel disabled={deleting}>ביטול</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={deleting}
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
          >
            {deleting ? 'מוחק...' : 'מחק ליד'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
