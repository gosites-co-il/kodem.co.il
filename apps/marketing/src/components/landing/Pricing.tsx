import { Check } from 'lucide-react';
import type { PublicPricingPlan } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { Badge } from '@kodem/design-system/components/ui/badge';
import { cn } from '@kodem/design-system/lib/utils';
import { track } from '../../lib/analytics';
import { formatPrice, planCta, useLivePlans, vatNote } from '../../lib/pricing';
import { SITE_CONFIG } from '../../lib/site-config';

const GRID: Record<number, string> = {
  1: 'mx-auto max-w-md',
  2: 'mx-auto max-w-4xl md:grid-cols-2',
  3: 'lg:grid-cols-3',
};

export function Pricing({ initialPlans }: { initialPlans: PublicPricingPlan[] }) {
  const plans = useLivePlans(initialPlans);
  const setupFees = new Set(plans.map((plan) => plan.setupFee));
  const sharedSetupFee = setupFees.size === 1 ? plans[0].setupFee : null;

  if (plans.length === 0) {
    return (
      <section id="pricing" className="bg-muted/40 py-16 text-center sm:py-20">
        <h2 className="text-2xl font-bold">המחירון מתעדכן</h2>
        <p className="mt-3 text-muted-foreground">
          <a href="/contact" className="underline underline-offset-4">
            דברו איתנו
          </a>{' '}
          ונתאים לכם תוכנית.
        </p>
      </section>
    );
  }

  return (
    <section id="pricing" className="bg-muted/40 py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <p className="text-center text-base font-medium text-muted-foreground">
          זכרת את המספר מהמחשבון? עכשיו תסתכל מה עולה לתקן את זה.
        </p>
        <h2 className="sr-only">מחירון</h2>

        <div className={cn('mt-10 grid gap-6', GRID[plans.length] ?? 'sm:grid-cols-2 xl:grid-cols-4')}>
          {plans.map((plan) => {
            const href = plan.selfServe
              ? `${SITE_CONFIG.appSignupBase}?plan=${encodeURIComponent(plan.id)}`
              : '/contact';
            const featured = Boolean(plan.badge);
            return (
              <article
                key={plan.id}
                className={cn(
                  'relative flex flex-col rounded-2xl border bg-card p-6 shadow-card transition duration-300 hover:-translate-y-0.5 hover:shadow-soft sm:p-8',
                  featured
                    ? 'border-[hsl(var(--glow))]/40 ring-2 ring-[hsl(var(--glow))]/30 lg:-translate-y-2'
                    : 'border-border',
                )}
              >
                {plan.badge ? (
                  <Badge className="absolute -top-3 start-1/2 -translate-x-1/2 rounded-full bg-cta text-cta-foreground">
                    {plan.badge}
                  </Badge>
                ) : null}
                <h3 className="text-xl font-bold">{plan.name}</h3>
                <p className="mt-2 text-3xl font-extrabold tracking-tight">
                  {plan.priceMonthly === 0 ? 'חינם' : formatPrice(plan.priceMonthly)}
                  {plan.priceMonthly > 0 ? (
                    <span className="whitespace-nowrap text-base font-medium text-muted-foreground">
                      {' '}
                      לחודש, {vatNote(plan)}
                    </span>
                  ) : null}
                </p>
                {sharedSetupFee === null && plan.setupFee > 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    דמי הקמה חד פעמיים {formatPrice(plan.setupFee)}
                  </p>
                ) : null}
                <p className="mt-2 text-sm text-muted-foreground">{plan.tagline}</p>
                <ul className="mt-6 flex-1 space-y-3">
                  {plan.features.map((f) => (
                    <li key={f} className="flex gap-2 text-sm">
                      <Check className="mt-0.5 size-4 shrink-0 text-cta" aria-hidden />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                <Button
                  asChild
                  size="lg"
                  className={cn(
                    'mt-8 h-12 w-full cursor-pointer',
                    featured
                      ? 'bg-cta text-cta-foreground hover:bg-cta/90'
                      : '',
                  )}
                >
                  <a
                    href={href}
                    onClick={() =>
                      track('pricing_cta_clicked', { plan: plan.id })
                    }
                  >
                    {planCta(plan)}
                  </a>
                </Button>
              </article>
            );
          })}
        </div>

        <p className="mx-auto mt-10 max-w-2xl text-center text-sm leading-relaxed text-muted-foreground">
          {sharedSetupFee === 0
            ? 'בלי דמי הקמה, עם ליווי אישי מלא עד שהמערכת עובדת.'
            : sharedSetupFee === null
              ? 'דמי ההקמה כוללים ליווי אישי מלא עד שהמערכת עובדת.'
              : `דמי הקמה חד פעמיים ${formatPrice(sharedSetupFee)}, ${vatNote(plans[0])}, כוללים ליווי אישי מלא עד שהמערכת עובדת.`}{' '}
          בלי אותיות קטנות, בלי תוספות מפתיעות.
        </p>
      </div>
    </section>
  );
}
