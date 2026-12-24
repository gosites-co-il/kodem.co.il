import { BOT_PAGE_URL } from './labels';

export function BlockedSiteNote() {
  return (
    <p className="text-sm leading-6">
      האתר חסם את הסורק שלנו. בקשו ממי שמנהל את האתר לאשר את KodemBot.{' '}
      <a href={BOT_PAGE_URL} target="_blank" rel="noopener noreferrer" className="font-medium underline">
        הסבר למנהלי אתרים
      </a>
    </p>
  );
}
