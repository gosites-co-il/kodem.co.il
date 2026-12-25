import { detectLanguage, extractPage } from './extract-page';

const URL_ = 'https://site.co.il/a';
const page = (body: string, head = '') => extractPage(`<html><head>${head}</head><body>${body}</body></html>`, URL_);

describe('extractPage text', () => {
  it('keeps headings, paragraphs and lists as simple Markdown', () => {
    const result = page(
      '<main><h1>מספרה  <b>בחיפה</b></h1><p>תספורת<br>וצבע</p><ul><li><p>גברים</p></li><li>נשים</li></ul><h4>שעות</h4></main>',
      '<title> מספרת &amp; דנה </title><meta name="description" content="תספורות בחיפה">',
    );
    expect(result.title).toBe('מספרת & דנה');
    expect(result.text).toBe('תספורות בחיפה\n\n# מספרה בחיפה\n\nתספורת\n\nוצבע\n\n- גברים\n- נשים\n\nשעות');
  });

  it('drops what is around the content', () => {
    const result = page(
      `<header>לוגו</header><nav>תפריט</nav><script>x()</script><style>a{}</style><noscript>הפעילו</noscript>
       <div class="cookie-bar">עוגיות</div><div id="CommentsList">תגובה</div><div class="my-popup">מבצע</div>
       <form><label>שם</label></form><svg><title>אייקון</title></svg><p>תוכן</p><footer>זכויות</footer>`,
    );
    expect(result.text).toBe('תוכן');
    expect(result.title).toBeNull();
  });

  it('keeps a header inside the article', () => {
    expect(page('<article><header><h2>כותרת</h2></header><p>גוף</p></article>').text).toBe('## כותרת\n\nגוף');
  });

  it('keeps a page whose body or main has such a class', () => {
    expect(extractPage('<body class="has-popup"><main class="comments-open"><p>תוכן</p></main></body>', URL_).text).toBe('תוכן');
  });

  it('keeps the content of a site that wraps the whole page in one form', () => {
    const html = '<form id="aspnetForm" method="post"><input value="x"><h1>מוסך</h1><button>שלח</button></form>';
    expect(page(html).text).toBe('# מוסך');
  });

  it('keeps the questions of an accordion, and drops the other buttons', () => {
    const result = page(
      `<h3><button aria-expanded="false">כמה זה עולה?<svg></svg></button></h3><div hidden>החל מ-100 ש"ח</div>
       <h3><button>יש חניה?</button></h3><div class="faq"><button aria-expanded="false">פתוח בשישי?</button><p>כן</p></div>
       <button>שליחה</button><button aria-expanded="false" aria-haspopup="menu">שפה</button>`,
    );
    expect(result.text).toBe('### כמה זה עולה?\n\nהחל מ-100 ש"ח\n\n### יש חניה?\n\nפתוח בשישי?\n\nכן');
  });

  it('separates links that touch each other, and only them', () => {
    expect(page('<a href="/a">שאלות נפוצות</a><a href="/b">מרכז ידע</a>').text).toBe('שאלות נפוצות מרכז ידע');
    expect(page('<p>ב<a href="/a">חיפה</a>, <b>מ</b>וסך</p>').text).toBe('בחיפה, מוסך');
  });

  it('finds no text in a page built by JavaScript, even with a description', () => {
    const result = page('<div id="root"></div><noscript>Enable JS</noscript>', '<meta name="description" content="אתר">');
    expect(result.text).toBe('');
  });

  it('gives equal text one hash, whatever its whitespace', () => {
    expect(page('<p>א  ב</p>').contentHash).toBe(page('\n<p>\nא ב </p>\n').contentHash);
    expect(page('<p>א ב</p>').contentHash).not.toBe(page('<p>א ג</p>').contentHash);
  });

  it('survives very deep nesting', () => {
    expect(page(`${'<div>'.repeat(50000)}<p>עמוק</p>`).text).toBe('עמוק');
  });
});

describe('extractPage links', () => {
  it('returns the pages of the same site once, menu included', () => {
    const result = page(
      '<nav><a href="/b/">ב</a><a href="/b#x">ב</a></nav><a href="https://other.com/">x</a><a href="/f.pdf">p</a><a href="mailto:a@b.co">m</a>',
    );
    expect(result.links).toEqual(['https://site.co.il/b']);
  });
});

describe('extractPage canonical', () => {
  const canonical = (...hrefs: string[]) =>
    page('<p>x</p>', hrefs.map((href) => `<link rel="canonical" href="${href}">`).join('')).canonicalUrl;

  it('accepts an address of the same site', () => {
    expect(canonical('https://www.site.co.il/b/')).toBe('https://www.site.co.il/b');
    expect(canonical('/b', '/b/')).toBe('https://site.co.il/b');
  });
  it.each([[['https://other.com/b']], [['https://127.0.0.1/b']], [['http://[']], [['/b', '/c']], [['']]])(
    'ignores %j',
    (hrefs) => {
      expect(canonical(...hrefs)).toBeNull();
    },
  );
});

describe('extractPage structured data', () => {
  const data = (...blocks: string[]) =>
    page('<p>x</p>', blocks.map((json) => `<script type="application/ld+json">${json}</script>`).join('')).structuredData;

  it('keeps business nodes, also inside @graph, and drops the rest', () => {
    const nodes = data(
      JSON.stringify({ '@graph': [{ '@type': 'WebSite', name: 'w' }, { '@type': 'Dentist', telephone: '03' }] }),
      JSON.stringify([{ '@type': ['Product'], name: 'p' }, { '@type': 'BreadcrumbList' }, { '@type': 'FAQPage' }]),
      '{broken',
    );
    expect(nodes).toEqual([{ '@type': 'Dentist', telephone: '03' }, { '@type': ['Product'], name: 'p' }, { '@type': 'FAQPage' }]);
  });

  it('stops at 50 KB', () => {
    const block = JSON.stringify({ '@type': 'Product', name: 'x'.repeat(20000) });
    expect(data(block, block, block)).toHaveLength(2);
  });
});

describe('detectLanguage', () => {
  const he = 'אנחנו מוסך מקצועי בחיפה ומטפלים בכל סוגי הרכב';
  it.each([
    [he, 'en', 'he'],
    [`${he} iPhone Galaxy Samsung`, null, 'he'],
    ['مرحبا بكم في متجرنا الجديد في حيفا', null, 'ar'],
    ['Добро пожаловать в наш магазин', 'en', 'ru'],
    ['Bienvenue dans notre nouveau magasin', 'fr-FR', 'fr'],
    ['Welcome to our brand new shop', null, 'en'],
    ['Welcome to our brand new shop', 'he', 'en'],
    ['קצר', 'he-IL', 'he'],
    ['קצר', null, null],
  ])('%s (declared %s) → %s', (text, declared, expected) => {
    expect(detectLanguage(text, declared)).toBe(expected);
  });
});
