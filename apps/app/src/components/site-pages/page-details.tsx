'use client';

import { useEffect, useState } from 'react';
import type { SitePageDetail } from '@kodem/contracts';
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
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@kodem/design-system/components/ui/sheet';
import { api, isApiError } from '../../lib/api';
import type { TreePage } from './build-page-tree';
import { FAILURE_LABELS, STATE_LABELS } from './labels';

const LANGUAGES = new Intl.DisplayNames(['he'], { type: 'language' });

function languageName(code: string): string {
  try {
    return LANGUAGES.of(code) ?? code;
  } catch {
    return code;
  }
}

/** What we stored from one page. Its text comes from the site, so it is only ever shown as text. */
export function PageDetails({
  page,
  canEdit,
  onClose,
  onDeleted,
}: {
  page: TreePage;
  canEdit: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { pageId } = page;
  const [detail, setDetail] = useState<SitePageDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!pageId) return;
    let current = true;
    setDetail(null);
    setError(null);
    api.getSitePage(pageId).then(
      (result) => current && setDetail(result.page),
      (err) => current && setError(isApiError(err) ? err.message : 'לא הצלחנו לטעון את הדף. נסו שוב.'),
    );
    return () => {
      current = false;
    };
  }, [pageId]);

  async function remove() {
    if (!pageId) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteSitePage(pageId);
      onDeleted();
    } catch (err) {
      setError(isApiError(err) ? err.message : 'המחיקה נכשלה. נסו שוב.');
      setConfirming(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Sheet open onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent side="left" className="flex w-full flex-col overflow-y-auto sm:max-w-xl">
        <SheetHeader className="text-start sm:text-start">
          <SheetTitle className="pe-8">{page.title || 'דף ללא כותרת'}</SheetTitle>
          <SheetDescription>
            {page.state ? STATE_LABELS[page.state] : null}
            {detail ? ` · נסרק ב-${new Date(detail.fetchedAt).toLocaleDateString('he-IL')}` : null}
            {detail?.language ? ` · ${languageName(detail.language)}` : null}
          </SheetDescription>
        </SheetHeader>
        <a
          href={page.url}
          target="_blank"
          rel="noopener noreferrer"
          dir="ltr"
          className="break-all text-end text-sm underline"
        >
          {page.url}
        </a>
        {page.failure ? (
          <p className="text-sm text-destructive">
            {FAILURE_LABELS[page.failure]}
            {pageId ? '. מוצג המידע מהסריקה הקודמת.' : ''}
          </p>
        ) : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {pageId && !detail && !error ? <p className="text-sm">טוען…</p> : null}
        {detail ? (
          <p dir="auto" className="flex-1 whitespace-pre-wrap break-words text-sm leading-6">
            {detail.text}
          </p>
        ) : null}
        {detail && canEdit ? (
          <Button type="button" variant="outline" className="self-start" onClick={() => setConfirming(true)}>
            מחיקת הדף
          </Button>
        ) : null}
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader className="text-start sm:text-start">
              <AlertDialogTitle>למחוק את הדף?</AlertDialogTitle>
              <AlertDialogDescription>כל הגרסאות של הדף יימחקו, ואי אפשר לשחזר אותן.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2">
              <AlertDialogCancel disabled={deleting}>ביטול</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={deleting}
                onClick={(event) => {
                  event.preventDefault();
                  void remove();
                }}
              >
                {deleting ? 'מוחק…' : 'מחיקה'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}
