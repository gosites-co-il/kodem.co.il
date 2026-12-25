import {
  SiteCrawlActiveError,
  SiteCrawlNotFoundError,
  SiteCrawlStateError,
  SiteQuotaExceededError,
  SiteSourceLimitError,
} from '@kodem/database';
import {
  InvalidSiteUrlError,
  SiteCrawlModeNotAllowedError,
  SiteRightsNotConfirmedError,
  TooManyPagesError,
} from '@kodem/platform/site-crawl';
import { toHttpError } from './site-crawl.errors';

describe('toHttpError', () => {
  it.each([
    [new InvalidSiteUrlError('x'), 400, 'הכתובת לא תקינה או לא שייכת לאתר הזה'],
    [new SiteRightsNotConfirmedError(), 400, 'צריך לאשר שהתוכן שלכם או שיש לכם רשות להשתמש בו'],
    [new TooManyPagesError(30), 400, 'אפשר לסרוק עד 30 דפים בכל פעם בתוכנית שלכם'],
    [new SiteSourceLimitError(), 400, 'אפשר להוסיף עד 5 דפים חיצוניים'],
    [new SiteCrawlModeNotAllowedError(), 403, 'הוספה למידע הקיים וסריקה אוטומטית זמינות בתוכניות בתשלום'],
    [new SiteQuotaExceededError(30, 12, 20), 403, 'נשארו לכם 18 דפים לסריקה החודש, ובחרתם 20'],
    [new SiteQuotaExceededError(30, 40, 20), 403, 'נשארו לכם 0 דפים לסריקה החודש, ובחרתם 20'],
    [new SiteCrawlNotFoundError(), 404, 'הסריקה לא נמצאה'],
    [new SiteCrawlActiveError(), 409, 'כבר יש סריקה פעילה לאתר הזה'],
    [new SiteCrawlStateError('done'), 409, 'הסריקה כבר הסתיימה או בוטלה'],
  ])('%s → %d', (error, status, message) => {
    const http = toHttpError(error);
    expect(http?.getStatus()).toBe(status);
    expect(http?.message).toBe(message);
  });

  it('leaves other errors alone', () => {
    expect(toHttpError(new Error('x'))).toBeNull();
  });
});
