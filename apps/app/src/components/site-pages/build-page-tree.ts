import type { SiteFailureReason, SitePageView, SiteSourceView } from '@kodem/contracts';

export type PageState = 'active' | 'new' | 'changed' | 'failed' | 'absent';

export interface TreePage {
  /** Identifies the page in a selection. */
  key: string;
  url: string;
  title: string | null;
  state?: PageState;
  failure?: SiteFailureReason;
  /** The stored page. A page that never succeeded has none. */
  pageId?: string;
  /** Shown beside the title. */
  note?: string;
}

export interface TreeNode {
  key: string;
  label: string;
  path: string;
  page: TreePage | null;
  children: TreeNode[];
  /** Pages under this node, without its own. */
  pageCount: number;
  /** Something under this node is not simply active. */
  hasIssue: boolean;
  /** Starts open. */
  open?: boolean;
}

interface Branch {
  segments: string[];
  page: TreePage | null;
  children: Map<string, Branch>;
}

/** The hierarchy of a site, from its addresses. */
export function buildPageTree(pages: TreePage[]): TreeNode[] {
  const root: Branch = { segments: [], page: null, children: new Map() };
  const sorted = pages
    .map((page) => ({ page, address: new URL(page.url) }))
    .sort((a, b) => (a.address.pathname < b.address.pathname ? -1 : a.address.pathname > b.address.pathname ? 1 : 0));

  for (const { page, address } of sorted) {
    const segments = address.pathname.split('/').filter(Boolean);
    // Pages of one path that differ in their query are different pages.
    const last = (segments.pop() ?? '') + address.search;
    let branch = root;
    for (const segment of segments) branch = childOf(branch, segment, segment);
    const own = childOf(branch, last, last);
    if (!own.page) own.page = page;
    else childOf(branch, page.url, last).page = page;
  }
  return [...root.children.values()].map((branch) => toNode(branch));
}

/** External pages have no common hierarchy: a flat list of full addresses. */
export function externalPageNodes(pages: TreePage[]): TreeNode[] {
  return pages.map((page) => {
    const address = new URL(page.url);
    const path = decode(address.host + address.pathname + address.search);
    return { key: `external:${page.key}`, label: page.title || path, path, page, children: [], pageCount: 0, hasIssue: false };
  });
}

export function groupNode(key: string, label: string, children: TreeNode[]): TreeNode {
  return { key: `group:${key}`, label, path: '', page: null, children, open: true, ...summary(children) };
}

/** The matching pages with their parents. */
export function filterTree(nodes: TreeNode[], match: (page: TreePage) => boolean): TreeNode[] {
  return nodes.flatMap((node) => {
    const children = filterTree(node.children, match);
    if (children.length === 0 && !(node.page && match(node.page))) return [];
    return [{ ...node, children, ...summary(children) }];
  });
}

/** Every page of the nodes, theirs included. */
export function pagesOf(nodes: TreeNode[]): TreePage[] {
  return nodes.flatMap((node) => [...(node.page ? [node.page] : []), ...pagesOf(node.children)]);
}

/** The stored pages of a source, with what failed in its last finished crawl. */
export function sourceTreePages(source: SiteSourceView, pages: SitePageView[]): TreePage[] {
  const { crawl } = source;
  const ended = crawl?.status === 'done' || crawl?.status === 'failed' || crawl?.status === 'awaiting_approval';
  const failures = new Map(ended ? crawl.failures.map(({ url, reason }) => [url, reason]) : []);

  const stored = pages
    .filter((page) => page.sourceId === source.id)
    .map((page): TreePage => {
      const failure = page.status === 'active' ? failures.get(page.url) : undefined;
      failures.delete(page.url);
      return { key: page.url, pageId: page.id, url: page.url, title: page.title, state: stateOf(page, failure), failure };
    });
  const neverStored = [...failures].map(
    ([url, failure]): TreePage => ({ key: url, url, title: null, state: 'failed', failure }),
  );
  return [...stored, ...neverStored];
}

function stateOf(page: SitePageView, failure: SiteFailureReason | undefined): PageState {
  if (page.status === 'absent') return 'absent';
  if (failure) return 'failed';
  return page.change === 'new' || page.change === 'changed' ? page.change : 'active';
}

function childOf(branch: Branch, key: string, segment: string): Branch {
  let child = branch.children.get(key);
  if (!child) {
    child = { segments: [...branch.segments, segment], page: null, children: new Map() };
    branch.children.set(key, child);
  }
  return child;
}

function toNode(branch: Branch, folded = 0): TreeNode {
  const [only, ...others] = branch.children.values();
  if (!branch.page && only && others.length === 0 && !only.page) return toNode(only, folded + 1);

  const children = [...branch.children.values()].map((child) => toNode(child));
  const path = `/${branch.segments.map(decode).join('/')}`;
  const name = branch.segments.slice(-1 - folded).map(decode).join('/');
  return {
    key: branch.page ? branch.page.key : `folder:${path}`,
    label: branch.page?.title || name || 'דף הבית',
    path,
    page: branch.page,
    children,
    ...summary(children),
  };
}

function summary(children: TreeNode[]): { pageCount: number; hasIssue: boolean } {
  let pageCount = 0;
  let hasIssue = false;
  for (const child of children) {
    pageCount += child.pageCount + (child.page ? 1 : 0);
    hasIssue ||= child.hasIssue || Boolean(child.page?.state && child.page.state !== 'active');
  }
  return { pageCount, hasIssue };
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
