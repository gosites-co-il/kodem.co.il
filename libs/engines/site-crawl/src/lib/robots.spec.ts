import { parseRobots } from './robots';

const allowed = (text: string, path: string) =>
  parseRobots(text, 'KodemBot').isAllowed(`https://site.co.il${path}`);

describe('parseRobots', () => {
  it('prefers the group of our own agent over *', () => {
    const text = 'User-agent: *\nDisallow: /\n\nUser-agent: kodembot\nDisallow: /private';
    expect(allowed(text, '/a')).toBe(true);
    expect(allowed(text, '/private/x')).toBe(false);
  });

  it('reads a group that names several agents, and ignores other agents', () => {
    const text = 'User-agent: Googlebot\nUser-agent: KodemBot\nDisallow: /x\nUser-agent: Other\nDisallow: /';
    expect(allowed(text, '/x')).toBe(false);
    expect(allowed(text, '/y')).toBe(true);
  });

  it('lets the longest match win, and Allow win a tie', () => {
    const text = 'User-agent: *\nDisallow: /shop\nAllow: /shop/open\nAllow: /tie\nDisallow: /tie';
    expect(allowed(text, '/shop/a')).toBe(false);
    expect(allowed(text, '/shop/open/a')).toBe(true);
    expect(allowed(text, '/tie')).toBe(true);
  });

  it('supports * and $', () => {
    const text = 'User-agent: *\nDisallow: /*.php$\nDisallow: /a*z';
    expect(allowed(text, '/x/y.php')).toBe(false);
    expect(allowed(text, '/x/y.php?a=1')).toBe(true);
    expect(allowed(text, '/a/b/z/c')).toBe(false);
  });

  it('matches Hebrew rules in either spelling', () => {
    expect(allowed('User-agent: *\nDisallow: /סודי', '/%D7%A1%D7%95%D7%93%D7%99')).toBe(false);
    expect(allowed('User-agent: *\nDisallow: /%d7%a1%d7%95%d7%93%d7%99', '/סודי')).toBe(false);
  });

  it('allows everything for an empty Disallow or an empty file', () => {
    expect(allowed('User-agent: *\nDisallow:', '/a')).toBe(true);
    expect(allowed('', '/a')).toBe(true);
  });

  it('collects sitemaps from anywhere and reads the crawl delay', () => {
    const rules = parseRobots(
      '\uFEFFSitemap: https://site.co.il/a.xml\r\nUser-agent: * # all\r\nCrawl-delay: 2.5\r\nsitemap: https://site.co.il/b.xml',
      'KodemBot',
    );
    expect(rules.sitemaps).toEqual(['https://site.co.il/a.xml', 'https://site.co.il/b.xml']);
    expect(rules.crawlDelayMs).toBe(2500);
  });

  it('stays fast on a rule made to be slow', () => {
    const started = Date.now();
    allowed(`User-agent: *\nDisallow: /${'*a'.repeat(500)}b`, `/${'a'.repeat(5000)}`);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
