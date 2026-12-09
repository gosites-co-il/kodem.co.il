import { cn } from '../../lib/utils';

/** Brand colours from the KODEM logo book (v1.0, 2026). */
export const KODEM_BRAND = {
  deepPurple: '#3D1673',
  closurePink: '#FF1778',
} as const;

/*
 * Glyph geometry on a 130-unit cap height. The O is split: the left
 * (pink) half is the lead that turned into a deal, the right half is the
 * ad spend. The E is three bars with no spine.
 */
const K_PATHS = [
  'M0 0H30V130H0Z',
  'M30 62L82 0H120L58 73Z',
  'M52 57L122 130H84L30 73Z',
];
const O_LEFT = 'M199 0A65 65 0 0 0 199 130V97A32 32 0 0 1 199 33Z';
const O_RIGHT = 'M202 0A65 65 0 0 1 202 130V97A32 32 0 0 0 202 33Z';
const D_PATH =
  'M292 0H336A65 65 0 0 1 336 130H292ZM322 31H336A34 34 0 0 1 336 99H322Z';
const E_PATHS = ['M428 0H520V27H428Z', 'M428 51.5H520V78.5H428Z', 'M428 103H520V130H428Z'];
const M_PATH =
  'M548 130V0H582L616 62L650 0H684V130H655V50L624 106H608L577 50V130Z';

type SvgProps = { className?: string; title?: string };

/**
 * Full KODEM wordmark. Letters use `currentColor`; the closing half of the O
 * is always brand pink. Set the text colour to deep purple on light
 * backgrounds and to white on dark ones.
 */
export function KodemWordmark({ className, title = 'KODEM' }: SvgProps) {
  return (
    <svg
      viewBox="0 0 684 130"
      xmlns="http://www.w3.org/2000/svg"
      role={title ? 'img' : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
      className={cn('h-5 w-auto', className)}
    >
      <g fill="currentColor">
        {K_PATHS.map((d) => (
          <path key={d} d={d} />
        ))}
        <path d={O_RIGHT} />
        <path d={D_PATH} fillRule="evenodd" />
        {E_PATHS.map((d) => (
          <path key={d} d={d} />
        ))}
        <path d={M_PATH} />
      </g>
      <path d={O_LEFT} fill={KODEM_BRAND.closurePink} />
    </svg>
  );
}

/**
 * The KO icon on its deep-purple tile — app icon, favicon and compact
 * brand mark. Size it with `className` (e.g. `size-9`).
 */
export function KodemMark({ className, title }: SvgProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={cn('size-9 shrink-0', className)}
    >
      <rect width="64" height="64" rx="15" fill={KODEM_BRAND.deepPurple} />
      <g transform="translate(11.5 22) scale(0.1535)">
        <g fill="#FFFFFF">
          {K_PATHS.map((d) => (
            <path key={d} d={d} />
          ))}
          <path d={O_RIGHT} />
        </g>
        <path d={O_LEFT} fill={KODEM_BRAND.closurePink} />
      </g>
    </svg>
  );
}
