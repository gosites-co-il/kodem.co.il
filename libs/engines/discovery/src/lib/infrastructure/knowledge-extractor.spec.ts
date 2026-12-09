import { extractFactsFromJsonLd } from './json-ld-extractor';
import {
  decodedPath,
  extractFaqFromHtml,
  extractMainText,
  extractPricesFromHtml,
  formatOpeningHoursHe,
  parseOpeningHoursSpecification,
  parseOpeningHoursText,
  policyKindForPath,
  readOffers,
} from './knowledge-extractor';
import { findInternalPages } from './social-detector';

describe('opening hours', () => {
  it('parses a single spec object with a dayOfWeek array and schema URLs', () => {
    const entries = parseOpeningHoursSpecification({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: [
        'https://schema.org/Sunday',
        'https://schema.org/Monday',
        'Tuesday',
        'Wednesday',
        'Thursday',
      ],
      opens: '9:00',
      closes: '18:00:00',
    });
    expect(entries).toEqual([
      { days: ['sun', 'mon', 'tue', 'wed', 'thu'], opens: '09:00', closes: '18:00' },
    ]);
  });

  it('groups per-day specs that share hours', () => {
    const entries = parseOpeningHoursSpecification([
      { dayOfWeek: 'Sunday', opens: '09:00', closes: '18:00' },
      { dayOfWeek: 'Monday', opens: '09:00', closes: '18:00' },
      { dayOfWeek: 'Friday', opens: '08:00', closes: '13:00' },
    ]);
    expect(entries).toEqual([
      { days: ['sun', 'mon'], opens: '09:00', closes: '18:00' },
      { days: ['fri'], opens: '08:00', closes: '13:00' },
    ]);
  });

  it('parses the openingHours text form, including ranges across the week', () => {
    expect(parseOpeningHoursText(['Su-Th 09:00-18:00', 'Fr 08:00-13:00'])).toEqual([
      { days: ['sun', 'mon', 'tue', 'wed', 'thu'], opens: '09:00', closes: '18:00' },
      { days: ['fri'], opens: '08:00', closes: '13:00' },
    ]);
    expect(parseOpeningHoursText('Mo,We 10:00-14:00')).toEqual([
      { days: ['mon', 'wed'], opens: '10:00', closes: '14:00' },
    ]);
  });

  it('formats Hebrew text with day ranges', () => {
    expect(
      formatOpeningHoursHe([
        { days: ['sun', 'mon', 'tue', 'wed', 'thu'], opens: '09:00', closes: '18:00' },
        { days: ['fri'], opens: '08:00', closes: '13:00' },
      ]),
    ).toBe('א׳–ה׳ 09:00–18:00 · ו׳ 08:00–13:00');
  });
});

describe('JSON-LD knowledge', () => {
  const nodes = [
    {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'HairSalon',
          name: 'מספרת דנה',
          telephone: '03-1234567',
          areaServed: ['תל אביב', { '@type': 'City', name: 'רמת גן' }],
          priceRange: '₪₪',
          paymentAccepted: 'Cash, Credit Card',
          openingHours: 'Su-Th 09:00-19:00',
          hasOfferCatalog: {
            '@type': 'OfferCatalog',
            itemListElement: [
              { '@type': 'Offer', itemOffered: { name: 'תספורת' }, price: '120', priceCurrency: 'ILS' },
              {
                '@type': 'OfferCatalog',
                itemListElement: [
                  { '@type': 'Offer', name: 'צבע', lowPrice: 250, highPrice: 400 },
                ],
              },
            ],
          },
        },
        {
          '@type': 'FAQPage',
          mainEntity: [
            {
              '@type': 'Question',
              name: 'יש חניה?',
              acceptedAnswer: { '@type': 'Answer', text: '<p>כן, חניון צמוד.</p>' },
            },
          ],
        },
      ],
    },
  ];

  const facts = extractFactsFromJsonLd(nodes, 'a1', 'WEBSITE');
  const value = (field: string) => facts.find((f) => f.field === field)?.value;

  it('reads knowledge from a LocalBusiness subtype', () => {
    expect(value('serviceAreas')).toEqual(['תל אביב', 'רמת גן']);
    expect(value('priceRange')).toBe('₪₪');
    expect(value('paymentMethods')).toEqual(['Cash', 'Credit Card']);
    expect(value('openingHours')).toBe('א׳–ה׳ 09:00–19:00');
    expect(value('openingHoursSpec')).toEqual([
      { days: ['sun', 'mon', 'tue', 'wed', 'thu'], opens: '09:00', closes: '19:00' },
    ]);
  });

  it('reads nested offer catalogs once each', () => {
    expect(value('pricing')).toEqual([
      { item: 'תספורת', priceFrom: 120, currency: 'ILS' },
      { item: 'צבע', priceFrom: 250, priceTo: 400, currency: 'ILS' },
    ]);
  });

  it('reads FAQPage questions without a business name and strips HTML', () => {
    expect(value('faqs')).toEqual([{ question: 'יש חניה?', answer: 'כן, חניון צמוד.' }]);
  });

  it('ignores offers without a price', () => {
    expect(readOffers({ offers: { name: 'ייעוץ' } })).toEqual([]);
  });
});

describe('HTML knowledge', () => {
  it('extracts FAQ pairs from details/summary and dt/dd', () => {
    const html = `
      <details><summary>כמה זמן לוקח משלוח?</summary><p>עד 3 ימי עסקים.</p></details>
      <dl><dt>אפשר לבטל הזמנה?</dt><dd>כן, עד 24 שעות לפני.</dd></dl>`;
    expect(extractFaqFromHtml(html)).toEqual([
      { question: 'כמה זמן לוקח משלוח?', answer: 'עד 3 ימי עסקים.' },
      { question: 'אפשר לבטל הזמנה?', answer: 'כן, עד 24 שעות לפני.' },
    ]);
  });

  it('extracts "<item> <price>" lines and skips prose', () => {
    const html = `
      <ul>
        <li>תספורת גברים - 80 ₪</li>
        <li>צבע: 250-400 ש"ח</li>
        <li>החלקה ₪600</li>
      </ul>
      <p>אצלנו המחירים הוגנים ומתחילים ב-80 ₪ לכל טיפול ותמיד יש מבצעים לחברי המועדון שלנו, כדאי להירשם ולקבל עדכונים על הטבות ושירותים חדשים שאנחנו מוסיפים כל עונה.</p>
      <li>טלפון 0521234567 ₪</li>`;
    expect(extractPricesFromHtml(html)).toEqual([
      { item: 'תספורת גברים', priceFrom: 80, currency: 'ILS' },
      { item: 'צבע', priceFrom: 250, priceTo: 400, currency: 'ILS' },
      { item: 'החלקה', priceFrom: 600, currency: 'ILS' },
    ]);
  });

  it('reads main content without the menu', () => {
    const html = '<nav>בית | אודות</nav><main><h1>מדיניות משלוחים</h1><p>משלוח חינם מעל 200 ₪.</p></main><footer>©</footer>';
    expect(extractMainText(html)).toBe('מדיניות משלוחים משלוח חינם מעל 200 ₪.');
  });
});

describe('page selection', () => {
  it('decodes Hebrew paths', () => {
    expect(decodedPath('https://x.co.il/%D7%A6%D7%95%D7%A8-%D7%A7%D7%A9%D7%A8')).toBe('/צור-קשר');
    expect(policyKindForPath('/מדיניות-משלוחים')).toBe('shipping');
  });

  it('finds Hebrew pages, ranks contact first and skips privacy pages', () => {
    const pages = findInternalPages(
      [
        'https://x.co.il/%D7%A9%D7%90%D7%9C%D7%95%D7%AA-%D7%A0%D7%A4%D7%95%D7%A6%D7%95%D7%AA',
        'https://x.co.il/privacy-policy',
        'https://x.co.il/%D7%A6%D7%95%D7%A8-%D7%A7%D7%A9%D7%A8',
        'https://other.com/contact',
      ],
      'https://x.co.il/',
    );
    expect(pages.map((p) => decodeURIComponent(new URL(p).pathname))).toEqual([
      '/צור-קשר',
      '/שאלות-נפוצות',
    ]);
  });
});
