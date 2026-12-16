'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { Button } from '@kodem/design-system/components/ui/button';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@kodem/design-system/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@kodem/design-system/components/ui/sheet';
import { Textarea } from '@kodem/design-system/components/ui/textarea';
import { useAuth } from '../../../providers/auth-provider';

/** Where the link will be shared; becomes utm_source so the lead's source is known. */
const PLACEMENTS = [
  { id: 'none', label: 'כללי (בלי סימון)' },
  { id: 'website', label: 'אתר' },
  { id: 'instagram', label: 'אינסטגרם' },
  { id: 'facebook', label: 'פייסבוק' },
  { id: 'whatsapp_status', label: 'סטטוס וואטסאפ' },
  { id: 'print', label: 'דפוס / שלט' },
] as const;

/** The workspace's public lead form: link, embed code, placements. */
export function LeadFormSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { workspace } = useAuth();
  const [origin, setOrigin] = useState('');
  const [placement, setPlacement] = useState<string>('none');
  const [copied, setCopied] = useState<'link' | 'embed' | null>(null);

  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const link = formLink(origin, workspace?.slug, placement);

  const embed = link
    ? `<iframe src="${link}" title="טופס יצירת קשר" style="width:100%;max-width:480px;height:620px;border:0" loading="lazy"></iframe>`
    : '';

  async function copy(text: string, what: 'link' | 'embed') {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied(null);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex w-full flex-col gap-5 overflow-y-auto sm:max-w-md">
        <SheetHeader className="text-start">
          <SheetTitle>טופס לידים</SheetTitle>
          <SheetDescription>
            כל מי שממלא את הטופס נכנס כליד ומופיע בשיחות. שתפו את הלינק או הטמיעו את הטופס באתר.
          </SheetDescription>
        </SheetHeader>

        {!workspace?.slug ? (
          <p className="text-sm text-muted-foreground">לא נמצאה כתובת לטופס של הסביבה.</p>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label>איפה תשתפו את הלינק?</Label>
              <Select value={placement} onValueChange={setPlacement}>
                <SelectTrigger aria-label="מקום השיתוף">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PLACEMENTS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">כך תדעו מאיפה הגיע כל ליד.</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="lead-form-link">לינק לטופס</Label>
              <div className="flex gap-2">
                <Input id="lead-form-link" dir="ltr" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="העתקת הלינק"
                  onClick={() => void copy(link, 'link')}
                >
                  {copied === 'link' ? <Check className="size-4" /> : <Copy className="size-4" />}
                </Button>
                <Button asChild variant="outline" size="icon" aria-label="פתיחת הטופס בלשונית חדשה">
                  <a href={link} target="_blank" rel="noreferrer">
                    <ExternalLink className="size-4" />
                  </a>
                </Button>
              </div>
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {copied === 'link' ? 'הלינק הועתק' : '\u00a0'}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="lead-form-embed">הטמעה באתר</Label>
              <Textarea
                id="lead-form-embed"
                dir="ltr"
                readOnly
                rows={4}
                className="font-mono text-xs"
                value={embed}
                onFocus={(e) => e.currentTarget.select()}
              />
              <div className="flex items-center gap-3">
                <Button type="button" variant="outline" size="sm" onClick={() => void copy(embed, 'embed')}>
                  {copied === 'embed' ? <Check className="size-4" /> : <Copy className="size-4" />}
                  העתקת הקוד
                </Button>
                <span className="text-xs text-muted-foreground">
                  מדביקים בעורך האתר (וורדפרס, Wix וכו׳) ברכיב HTML.
                </span>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function formLink(origin: string, slug: string | undefined, placement: string): string {
  if (!slug || !origin) return '';
  const url = new URL(`/f/${encodeURIComponent(slug)}`, origin);
  if (placement !== 'none') url.searchParams.set('utm_source', placement);
  return url.toString();
}
