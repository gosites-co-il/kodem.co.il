import Link from 'next/link';
import { cn } from '@kodem/design-system/lib/utils';
import {
  KodemMark,
  KodemWordmark,
} from '@kodem/design-system/components/ui/kodem-logo';
import { ROUTES } from '../../lib/constants';

/** Compact brand mark + wordmark for auth / setup surfaces. */
export function AuthBrandLogo({
  href = ROUTES.login,
  inverted = false,
}: {
  href?: string | null;
  inverted?: boolean;
}) {
  const className = cn(
    'inline-flex items-center gap-2',
    inverted ? 'text-white' : 'text-[#3D1673] dark:text-white',
  );

  const mark = (
    <>
      <KodemMark className="size-8" />
      <KodemWordmark className="h-4" />
    </>
  );

  if (href === null) {
    return <span className={className}>{mark}</span>;
  }

  return (
    <Link href={href} className={className}>
      {mark}
    </Link>
  );
}
