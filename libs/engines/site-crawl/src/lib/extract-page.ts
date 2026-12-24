import { createHash } from 'node:crypto';
import { Parser } from 'htmlparser2';
import { isPageAddress, isSameSite, normalizePageUrl } from './page-url';

/** Raise when the extraction changes, to know which stored pages to read again. */
export const EXTRACTION_VERSION = 1;

export interface ExtractedPage {
  title: string | null;
  /** Simple Markdown; empty when the page shows no text without JavaScript. */
  text: string;
  canonicalUrl: string | null;
  contentHash: string;
  /** Pages of the same site, menus included. */
  links: string[];
  language: string | null;
  structuredData: Record<string, unknown>[];
}

const MAX_LINKS = 5000;
const MAX_STRUCTURED_DATA = 50 * 1024;

const SKIPPED = new Set([
  'nav', 'footer', 'script', 'style', 'noscript', 'template', 'svg', 'iframe', 'object', 'canvas',
  'select', 'textarea',
]);
const SKIPPED_CLASS = /cookie|comment|popup/i;
/** Wrappers of the whole page: a class such as "has-popup" on them says nothing about their content. */
const NEVER_SKIPPED_BY_CLASS = new Set(['html', 'body', 'main', 'article']);
const BLOCKS = new Set([
  'address', 'article', 'aside', 'blockquote', 'br', 'dd', 'details', 'div', 'dl', 'dt', 'fieldset', 'figcaption',
  'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'ol', 'p', 'pre', 'section', 'summary',
  'table', 'tbody', 'tr', 'ul',
]);
const PREFIXES: Readonly<Record<string, string>> = { h1: '# ', h2: '## ', h3: '### ', li: '- ' };

/** ASP.NET sites wrap the whole page in one form. */
function isPageForm(attributes: Record<string, string>): boolean {
  return /^(aspnetform|form1)$/i.test(attributes['id'] ?? '') || /\.aspx(\?|$)/i.test(attributes['action'] ?? '');
}

const HEADING = /^(h[1-6]|summary)$/;

/** The question of an accordion is a button, usually inside a heading. */
function isAccordionTitle(attributes: Record<string, string>, open: { name: string }[]): boolean {
  if ('aria-haspopup' in attributes) return false;
  return 'aria-expanded' in attributes || open.some(({ name }) => HEADING.test(name));
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim();

export function extractPage(html: string, url: string): ExtractedPage {
  const lines: string[] = [];
  const links = new Set<string>();
  const canonicals = new Set<string>();
  const jsonBlocks: string[] = [];
  const open: { name: string; skipped: boolean }[] = [];
  let base = url;
  let title: string | null = null;
  let description = '';
  let declaredLanguage: string | null = null;
  let line = '';
  let prefix = '';
  let skipping = 0;
  let contentDepth = 0;
  /** A link just ended: one that touches it is a separate item, not the same word. */
  let afterLink = false;
  /** Where text goes instead of the page: the title or a JSON-LD block. */
  let capture: { name: string; text: string } | null = null;

  const flush = () => {
    const text = clean(line);
    line = '';
    if (!text) return;
    lines.push(prefix + text);
    prefix = '';
  };

  const isSkipped = (name: string, attributes: Record<string, string>): boolean => {
    if (SKIPPED.has(name)) return true;
    if (name === 'button') return !isAccordionTitle(attributes, open);
    if (name === 'header') return contentDepth === 0;
    if (name === 'form') return !isPageForm(attributes);
    return (
      !NEVER_SKIPPED_BY_CLASS.has(name) &&
      SKIPPED_CLASS.test(`${attributes['class'] ?? ''} ${attributes['id'] ?? ''}`)
    );
  };

  const readHead = (name: string, attributes: Record<string, string>) => {
    if (name === 'html') declaredLanguage = attributes['lang'] ?? null;
    else if (name === 'base' && attributes['href']) base = normalizePageUrl(attributes['href'], url) ?? url;
    else if (name === 'meta' && attributes['name']?.toLowerCase() === 'description') {
      description ||= clean(attributes['content'] ?? '');
    } else if (name === 'link' && /(^|\s)canonical(\s|$)/i.test(attributes['rel'] ?? '')) {
      canonicals.add(normalizePageUrl(attributes['href'] ?? '', url) ?? '');
    } else if (name === 'a' && attributes['href'] && links.size < MAX_LINKS) {
      const link = normalizePageUrl(attributes['href'], base);
      if (link && isSameSite(link, url) && isPageAddress(link)) links.add(link);
    }
  };

  const parser = new Parser({
    onopentag(name, attributes) {
      readHead(name, attributes);
      if (name === 'title' && title === null && !skipping) capture = { name, text: '' };
      if (name === 'script' && attributes['type']?.toLowerCase().trim() === 'application/ld+json') {
        capture = { name, text: '' };
      }
      const skipped = isSkipped(name, attributes);
      open.push({ name, skipped });
      if (skipped) skipping += 1;
      if (name === 'main' || name === 'article') contentDepth += 1;
      if (skipping) return;
      if (BLOCKS.has(name)) flush();
      if (PREFIXES[name]) prefix = PREFIXES[name];
      if (name === 'a' && afterLink) line += ' ';
    },
    ontext(text) {
      if (capture) capture.text += text;
      else if (!skipping) {
        line += text;
        afterLink = false;
      }
    },
    onclosetag(name) {
      if (capture?.name === name) {
        if (name === 'title') title = clean(capture.text) || null;
        else jsonBlocks.push(capture.text);
        capture = null;
      }
      if (!skipping) {
        if (BLOCKS.has(name)) flush();
        else if (name === 'td' || name === 'th') line += ' ';
        afterLink = name === 'a';
        if (PREFIXES[name]) prefix = '';
      }
      if (open.pop()?.skipped) skipping -= 1;
      if (name === 'main' || name === 'article') contentDepth -= 1;
    },
  });
  parser.end(html);
  flush();

  const text = lines.length ? joinLines(description ? [description, ...lines] : lines) : '';
  const [canonical] = canonicals;
  return {
    title,
    text,
    canonicalUrl: canonicals.size === 1 && canonical && isSameSite(canonical, url) ? canonical : null,
    contentHash: createHash('sha256').update(`${title ?? ''}\n${text}`).digest('hex'),
    links: [...links],
    language: detectLanguage(text, declaredLanguage),
    structuredData: readStructuredData(jsonBlocks),
  };
}

function joinLines(lines: string[]): string {
  let text = '';
  let previous = '';
  for (const line of lines) {
    const sameList = line.startsWith('- ') && previous.startsWith('- ');
    text += (previous && (sameList ? '\n' : '\n\n')) + line;
    previous = line;
  }
  return text;
}

const BUSINESS_TYPES = new Set(['organization', 'localbusiness', 'corporation', 'product', 'service', 'offer', 'faqpage']);
/** LocalBusiness has over a hundred subtypes; what they share is one of these. */
const BUSINESS_FIELDS = ['telephone', 'address', 'openingHours', 'openingHoursSpecification', 'priceRange'];

function isBusinessNode(node: Record<string, unknown>): boolean {
  const types = [node['@type']].flat().map((type) => String(type).toLowerCase());
  if (types.includes('person')) return false;
  return types.some((type) => BUSINESS_TYPES.has(type)) || BUSINESS_FIELDS.some((field) => field in node);
}

function readStructuredData(blocks: string[]): Record<string, unknown>[] {
  const kept: Record<string, unknown>[] = [];
  let size = 0;
  for (const block of blocks) {
    try {
      const pending: unknown[] = [JSON.parse(block)].flat();
      for (let node = pending.shift(); node !== undefined; node = pending.shift()) {
        if (!node || typeof node !== 'object') continue;
        const record = node as Record<string, unknown>;
        if (Array.isArray(record['@graph'])) pending.unshift(...record['@graph']);
        if (!isBusinessNode(record)) continue;
        size += Buffer.byteLength(JSON.stringify(record));
        if (size > MAX_STRUCTURED_DATA) return kept;
        kept.push(record);
      }
    } catch {
      // Broken JSON-LD is common: the page text still counts.
    }
  }
  return kept;
}

const SCRIPTS = [
  { letters: /\p{Script=Hebrew}/gu, language: 'he', others: ['yi'] },
  { letters: /\p{Script=Arabic}/gu, language: 'ar', others: ['fa', 'ur'] },
  { letters: /\p{Script=Cyrillic}/gu, language: 'ru', others: ['uk', 'bg', 'sr', 'be', 'mk', 'kk'] },
];
const MIN_LETTERS = 20;
/** Hebrew pages are full of English product names; the other way round is rare. */
const MIN_SHARE = 0.25;

/** By the letters first: many Hebrew sites wrongly declare English. */
export function detectLanguage(text: string, declared: string | null): string | null {
  const declaredCode = /^[a-z]{2,3}(?=$|[-_])/i.exec(declared?.trim() ?? '')?.[0].toLowerCase() ?? null;
  const sample = text.slice(0, 20000);
  const count = (pattern: RegExp) => sample.match(pattern)?.length ?? 0;
  const letters = count(/\p{L}/gu);
  if (letters < MIN_LETTERS) return declaredCode;

  const [top] = SCRIPTS.map((script) => ({ ...script, share: count(script.letters) / letters })).sort(
    (a, b) => b.share - a.share,
  );
  if (top.share >= MIN_SHARE) return declaredCode && top.others.includes(declaredCode) ? declaredCode : top.language;
  if (count(/\p{Script=Latin}/gu) / letters < 0.5) return declaredCode;
  const otherScript = SCRIPTS.some((s) => s.language === declaredCode || s.others.includes(declaredCode ?? ''));
  return declaredCode && !otherScript ? declaredCode : 'en';
}
