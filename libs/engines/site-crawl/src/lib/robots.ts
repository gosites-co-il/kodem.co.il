import { upperCaseEscapes } from './page-url';

export interface RobotsRules {
  isAllowed(url: string): boolean;
  sitemaps: string[];
  crawlDelayMs: number | null;
}

interface Rule {
  allow: boolean;
  pattern: string;
}

interface Group {
  agents: string[];
  rules: Rule[];
  crawlDelayMs: number | null;
}

/** Percent-encodes what a URL would, so a rule in Hebrew matches an encoded path. */
function encodePattern(pattern: string): string {
  return upperCaseEscapes(pattern.replace(/[^\x21-\x7e]+/gu, (text) => encodeURI(text)));
}

/** `*` matches anything and a final `$` is the end. Linear, unlike a regular expression. */
function matches(pattern: string, path: string): boolean {
  const toEnd = pattern.endsWith('$');
  const parts = (toEnd ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(parts[0])) return false;
  let position = parts[0].length;
  if (parts.length === 1) return !toEnd || position === path.length;
  for (const part of parts.slice(1, -1)) {
    const found = path.indexOf(part, position);
    if (found < 0) return false;
    position = found + part.length;
  }
  const last = parts[parts.length - 1];
  return toEnd ? path.length - last.length >= position && path.endsWith(last) : path.indexOf(last, position) >= 0;
}

function parseGroups(text: string): { groups: Group[]; sitemaps: string[] } {
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let group: Group | null = null;
  let namingAgents = false;

  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const [content] = line.split('#', 1);
    const colon = content.indexOf(':');
    if (colon < 0) continue;
    const field = content.slice(0, colon).trim().toLowerCase();
    const value = content.slice(colon + 1).trim();

    if (field === 'sitemap') {
      if (value) sitemaps.push(value);
    } else if (field === 'user-agent') {
      if (!group || !namingAgents) {
        group = { agents: [], rules: [], crawlDelayMs: null };
        groups.push(group);
      }
      group.agents.push(value.toLowerCase());
      namingAgents = true;
    } else if (group) {
      namingAgents = false;
      if ((field === 'allow' || field === 'disallow') && value) {
        group.rules.push({ allow: field === 'allow', pattern: encodePattern(value) });
      } else if (field === 'crawl-delay' && Number(value) > 0) {
        group.crawlDelayMs = Math.round(Number(value) * 1000);
      }
    }
  }
  return { groups, sitemaps };
}

export function parseRobots(text: string, agent: string): RobotsRules {
  const { groups, sitemaps } = parseGroups(text);
  const own = groups.filter((group) => group.agents.includes(agent.toLowerCase()));
  const applied = own.length ? own : groups.filter((group) => group.agents.includes('*'));
  const rules = applied.flatMap((group) => group.rules);
  const delays = applied.flatMap((group) => group.crawlDelayMs ?? []);

  return {
    sitemaps,
    crawlDelayMs: delays.length ? Math.max(...delays) : null,
    isAllowed(url) {
      if (!URL.canParse(url)) return false;
      const { pathname, search } = new URL(url);
      const path = upperCaseEscapes(pathname + search);
      let best: Rule | null = null;
      for (const rule of rules) {
        const length = best?.pattern.length ?? -1;
        const stronger = rule.pattern.length > length || (rule.pattern.length === length && rule.allow);
        if (stronger && matches(rule.pattern, path)) best = rule;
      }
      return best?.allow ?? true;
    },
  };
}
