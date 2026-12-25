import { createHash } from 'node:crypto';
import type { ExportPage } from '@kodem/contracts';

export interface ExportFile {
  path: string;
  body: string;
}

const MAX_SLUG = 60;

/** One folder per source, inside one per workspace. */
export function exportFolder(workspaceId: string, sourceId: string): string {
  for (const id of [workspaceId, sourceId]) {
    if (!/^[\w-]+$/.test(id)) throw new Error('Not an id that can name a folder');
  }
  return `sites/${workspaceId}/${sourceId}/`;
}

/** Readable where the address is; the hash of the whole address keeps names apart. */
function fileName(url: string): string {
  const { pathname } = new URL(url);
  const slug = pathname
    .toLowerCase()
    .replace(/%[0-9a-f]{2}/g, '-')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_SLUG)
    .replace(/^-+|-+$/g, '');
  const hash = createHash('sha256').update(url).digest('hex').slice(0, 12);
  return `${slug || (pathname === '/' ? 'home' : 'page')}-${hash}.md`;
}

/** A JSON string is a valid YAML one, once every kind of line break is escaped. */
function yaml(value: string | null): string {
  return JSON.stringify(value).replace(
    /[\u0085\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

export function pageFile(folder: string, page: ExportPage): ExportFile {
  const header = [
    `url: ${yaml(page.url)}`,
    `title: ${yaml(page.title)}`,
    `language: ${yaml(page.language)}`,
    `fetchedAt: ${yaml(page.fetchedAt)}`,
  ];
  return { path: folder + fileName(page.url), body: `---\n${header.join('\n')}\n---\n\n${page.text}\n` };
}

export function indexFile(folder: string, pages: Omit<ExportPage, 'id' | 'text'>[], exportedAt: string): ExportFile {
  const entries = pages.map(({ url, title, language, fetchedAt }) => ({ file: fileName(url), url, title, language, fetchedAt }));
  return { path: `${folder}index.json`, body: JSON.stringify({ exportedAt, pages: entries }, null, 2) };
}
