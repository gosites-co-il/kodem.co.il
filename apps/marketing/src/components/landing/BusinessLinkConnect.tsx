import { useId } from 'react';
import { Check } from 'lucide-react';
import { BUSINESS_SEARCH_NAME_PATTERN } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { Input } from '@kodem/design-system/components/ui/input';
import { cn } from '@kodem/design-system/lib/utils';
import { SITE_CONFIG } from '../../lib/site-config';

const DEFAULT_PROOFS = [
  'בלי כרטיס אשראי להתחלה',
  'בלי ידע טכני',
  'הקמה מלווה תוך 30 דקות',
] as const;

type Props = {
  /** When false, disable interactive controls (e.g. off-screen carousel slide). */
  active?: boolean;
  className?: string;
  /** Hide the proof checklist under the form. */
  showProofs?: boolean;
  proofs?: readonly string[];
  /** Lighter secondary text when the form sits on a dark section. */
  onDark?: boolean;
};

export function BusinessLinkConnect({
  active = true,
  className,
  showProofs = true,
  proofs = DEFAULT_PROOFS,
  onDark = false,
}: Props) {
  const inputId = useId();
  const muted = onDark ? 'text-white/85' : 'text-muted-foreground';

  return (
    <div className={cn('w-full max-w-xl', className)}>
      <form
        method="get"
        action={`${SITE_CONFIG.appUrl.replace(/\/$/, '')}/setup/business-discovery`}
        aria-label="חיפוש לפי שם העסק"
        onSubmit={(event) => {
          const fields = event.currentTarget.elements;
          const name = fields.namedItem('businessName') as HTMLInputElement;
          name.value = name.value.trim();
          (fields.namedItem('returnTo') as HTMLInputElement).value = window.location.href;
        }}
      >
        <input type="hidden" name="returnTo" />
        <label htmlFor={inputId} className={cn('mb-2 block text-sm', muted)}>שם העסק</label>
        <div className="flex flex-col gap-2 rounded-full border border-border bg-card p-1.5 text-card-foreground shadow-card sm:flex-row sm:items-center">
          <Input
            id={inputId}
            name="businessName"
            dir="auto"
            autoComplete="organization"
            placeholder="למשל: קפה הנמל"
            maxLength={80}
            pattern={BUSINESS_SEARCH_NAME_PATTERN}
            title="יש להזין שם עסק, לא כתובת אתר."
            tabIndex={active ? 0 : -1}
            required
            className="h-11 min-w-0 border-0 bg-transparent text-base text-foreground shadow-none placeholder:text-muted-foreground sm:flex-1"
          />
          <Button
            type="submit"
            size="lg"
            tabIndex={active ? 0 : -1}
            className="h-11 w-full shrink-0 cursor-pointer rounded-full bg-cta px-6 text-cta-foreground hover:bg-cta/90 sm:w-auto"
          >
            חיפוש העסק
          </Button>
        </div>
      </form>

      {showProofs ? (
        <ul
          className={cn(
            'mt-8 flex flex-col items-center gap-3 text-sm sm:flex-row sm:flex-wrap sm:justify-center sm:gap-6',
            muted,
          )}
        >
          {proofs.map((label) => (
            <li key={label} className={cn('inline-flex items-center gap-2', muted)}>
              <Check
                className={cn('size-4 shrink-0', onDark ? 'text-[hsl(var(--spark))]' : 'text-cta')}
                aria-hidden
              />
              <span className={muted}>{label}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
