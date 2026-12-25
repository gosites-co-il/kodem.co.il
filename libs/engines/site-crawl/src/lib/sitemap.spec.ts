import { parseSitemap } from './sitemap';

describe('parseSitemap', () => {
  it('reads the pages of a urlset, without image addresses', () => {
    const xml = `<?xml version="1.0"?><urlset xmlns="x"><url><loc> https://s.co.il/a?x=1&amp;y=2 </loc>
      <image:image><image:loc>https://s.co.il/i.jpg</image:loc></image:image></url>
      <url><loc><![CDATA[https://s.co.il/b]]></loc></url></urlset>`;
    expect(parseSitemap(xml)).toEqual({ kind: 'pages', urls: ['https://s.co.il/a?x=1&y=2', 'https://s.co.il/b'] });
  });

  it('reads a sitemap index', () => {
    const xml = '<sitemapindex><sitemap><loc>https://s.co.il/1.xml</loc></sitemap></sitemapindex>';
    expect(parseSitemap(xml)).toEqual({ kind: 'index', urls: ['https://s.co.il/1.xml'] });
  });

  it('returns null for HTML and for nothing', () => {
    expect(parseSitemap('<!doctype html><html><body><loc>x</loc></body></html>')).toBeNull();
    expect(parseSitemap('')).toBeNull();
  });

  it('never resolves an external entity', () => {
    const xml = `<!DOCTYPE urlset [<!ENTITY f SYSTEM "file:///etc/passwd">]><urlset><url><loc>&f;</loc></url></urlset>`;
    expect(JSON.stringify(parseSitemap(xml))).not.toContain('root:');
  });
});
