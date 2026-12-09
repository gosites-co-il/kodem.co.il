import { cn } from '@kodem/design-system/lib/utils';
import {
  KodemMark,
  KodemWordmark,
} from '@kodem/design-system/components/ui/kodem-logo';
import { SITE_CONFIG } from '../../lib/site-config';

type Props = {
  className?: string;
  markOnly?: boolean;
};

export function Logo({ className, markOnly }: Props) {
  return (
    <a
      href="/"
      className={cn(
        'group inline-flex items-center gap-2.5 text-[#3D1673] dark:text-white',
        className,
      )}
      aria-label={`${SITE_CONFIG.name} — דף הבית`}
    >
      <KodemMark className="size-9 shadow-soft" />
      {markOnly ? null : <KodemWordmark className="h-[1.1rem]" title="" />}
    </a>
  );
}
