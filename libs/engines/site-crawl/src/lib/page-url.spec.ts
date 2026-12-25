import { byPriority, isPageAddress, isSameSite, isSuggestedPage, normalizePageUrl } from './page-url';

const ENCODED = 'https://site.co.il/%D7%A9%D7%99%D7%A8%D7%95%D7%AA%D7%99%D7%9D';

describe('normalizePageUrl', () => {
  it.each([
    ['HTTPS://Site.co.il/a/#x', 'https://site.co.il/a'],
    ['https://site.co.il', 'https://site.co.il/'],
    ['http://site.co.il/a', 'https://site.co.il/a'],
    ['https://site.co.il/a?utm_source=x&id=7&fbclid=1&gclid=2', 'https://site.co.il/a?id=7'],
    ['https://site.co.il/a?utm_source=x', 'https://site.co.il/a'],
    ['https://site.co.il/שירותים', ENCODED],
    ['https://site.co.il/%D7%A9%D7%99%D7%A8%D7%95%D7%AA%D7%99%D7%9D', ENCODED],
    [ENCODED.replace(/%../g, (hex) => hex.toLowerCase()), ENCODED],
  ])('%s → %s', (raw, expected) => {
    expect(normalizePageUrl(raw)).toBe(expected);
  });

  it('resolves a relative link', () => {
    expect(normalizePageUrl('../b', 'https://site.co.il/a/c')).toBe('https://site.co.il/b');
  });

  it.each(['mailto:a@b.co', 'javascript:alert(1)', 'https://user:pw@site.co.il/', 'https://site.co.il:8443/', 'nope', ''])(
    'refuses %s',
    (raw) => {
      expect(normalizePageUrl(raw)).toBeNull();
    },
  );
});

describe('isSameSite', () => {
  it('treats www and the bare domain as one site, and nothing else', () => {
    expect(isSameSite('https://www.site.co.il/a', 'https://site.co.il/')).toBe(true);
    expect(isSameSite('https://shop.site.co.il/', 'https://site.co.il/')).toBe(false);
    expect(isSameSite('https://site.co.il.evil.com/', 'https://site.co.il/')).toBe(false);
  });
});

describe('isSuggestedPage', () => {
  it.each(['/', '/services', '/מחירון', '/contact', '/about', '/en/pricing'])('suggests %s', (path) => {
    expect(isSuggestedPage(normalizePageUrl(path, 'https://site.co.il') as string)).toBe(true);
  });
  it.each(['/blog/post-1', '/privacy', '/blog/how-to-choose-a-service'])('does not suggest %s', (path) => {
    expect(isSuggestedPage(normalizePageUrl(path, 'https://site.co.il') as string)).toBe(false);
  });
});

describe('byPriority', () => {
  it('puts business pages first, and the blog and legal pages last', () => {
    const urls = ['/blog/1', '/privacy', '/team', '/services', '/gallery', '/'].map((path) => `https://site.co.il${path}`);
    expect(byPriority(urls).map((url) => new URL(url).pathname)).toEqual(['/services', '/', '/team', '/gallery', '/blog/1', '/privacy']);
  });
});

describe('isPageAddress', () => {
  it('leaves out files that are not pages', () => {
    expect(isPageAddress('https://site.co.il/menu.PDF')).toBe(false);
    expect(isPageAddress('https://site.co.il/a.jpg?x=1')).toBe(false);
    expect(isPageAddress('https://site.co.il/about.html')).toBe(true);
    expect(isPageAddress('https://site.co.il/v1.2')).toBe(true);
  });
});
