import type { PublicPricingPlan } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { PageHero } from '../site/PageHero';
import { Pricing } from '../landing/Pricing';
import { FAQ } from '../landing/FAQ';
import { Comparison } from '../landing/Comparison';
import { PRIMARY_CTA_LABEL } from '../../lib/site-config';

export function PricingPage({ plans }: { plans: PublicPricingPlan[] }) {
  return (
    <>
      <PageHero
        eyebrow="מחירון שקוף"
        title={'תזכור את המספר מהמחשבון.\nעכשיו תסתכל על המחירים.'}
        description="תוכניות ברורות. בלי אותיות קטנות. ליווי מלא בהקמה."
        align="center"
      >
        <Button
          asChild
          size="lg"
          className="h-12 cursor-pointer rounded-full bg-cta px-6 text-cta-foreground hover:bg-cta/90"
        >
          <a href="/#loss-calculator">{PRIMARY_CTA_LABEL}</a>
        </Button>
      </PageHero>
      <Pricing initialPlans={plans} />
      <Comparison />
      <FAQ />
    </>
  );
}
