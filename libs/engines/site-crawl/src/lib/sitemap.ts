import { Parser } from 'htmlparser2';

export type Sitemap = { kind: 'index' | 'pages'; urls: string[] };

/** Null when the document is not a sitemap. htmlparser2 never loads external entities. */
export function parseSitemap(xml: string): Sitemap | null {
  let kind: Sitemap['kind'] | null = null;
  let root: string | null = null;
  const urls: string[] = [];
  const open: string[] = [];
  let loc: string | null = null;

  const parser = new Parser(
    {
      onopentag(name) {
        root ??= name;
        if (root === 'urlset') kind = 'pages';
        else if (root === 'sitemapindex') kind = 'index';
        const parent = open[open.length - 1];
        if (name === 'loc' && (parent === 'url' || parent === 'sitemap')) loc = '';
        open.push(name);
      },
      ontext(text) {
        if (loc !== null) loc += text;
      },
      onclosetag(name) {
        open.pop();
        if (name === 'loc' && loc !== null) {
          if (loc.trim()) urls.push(loc.trim());
          loc = null;
        }
      },
    },
    { xmlMode: true },
  );
  parser.end(xml);
  return kind ? { kind, urls } : null;
}
