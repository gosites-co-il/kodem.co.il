import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { SITE_CRAWL_LIMITS } from '@kodem/contracts';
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

/** What the owner is told. Null for an error that is not theirs to fix. */
export function toHttpError(error: unknown): HttpException | null {
  if (error instanceof InvalidSiteUrlError) {
    return new BadRequestException('הכתובת לא תקינה או לא שייכת לאתר הזה');
  }
  if (error instanceof SiteRightsNotConfirmedError) {
    return new BadRequestException('צריך לאשר שהתוכן שלכם או שיש לכם רשות להשתמש בו');
  }
  if (error instanceof TooManyPagesError) {
    return new BadRequestException(`אפשר לסרוק עד ${error.max} דפים בכל פעם בתוכנית שלכם`);
  }
  if (error instanceof SiteSourceLimitError) {
    return new BadRequestException(`אפשר להוסיף עד ${SITE_CRAWL_LIMITS.maxExternalSources} דפים חיצוניים`);
  }
  if (error instanceof SiteCrawlModeNotAllowedError) {
    return new ForbiddenException('הוספה למידע הקיים וסריקה אוטומטית זמינות בתוכניות בתשלום');
  }
  if (error instanceof SiteQuotaExceededError) {
    const left = Math.max(0, error.limit - error.used);
    return new ForbiddenException(`נשארו לכם ${left} דפים לסריקה החודש, ובחרתם ${error.requested}`);
  }
  if (error instanceof SiteCrawlNotFoundError) return new NotFoundException('הסריקה לא נמצאה');
  if (error instanceof SiteCrawlActiveError) return new ConflictException('כבר יש סריקה פעילה לאתר הזה');
  if (error instanceof SiteCrawlStateError) return new ConflictException('הסריקה כבר הסתיימה או בוטלה');
  return null;
}
