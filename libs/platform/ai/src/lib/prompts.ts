export const PROMPT_TEMPLATES = {
  discovery: `Analyze the business at {{websiteUrl}} named "{{businessName}}".
Return structured JSON with industry, services, and hypotheses.`,

  insight: `Given business profile: {{profile}}
Generate 3-5 insights explaining what is happening and why it matters.`,

  recommendation: `Given insights: {{insights}}
Suggest the single best next action with expected impact.`,
} as const;

export function renderTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  return Object.entries(vars).reduce(
    (text, [key, value]) =>
      text.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), value),
    template,
  );
}

export const BUSINESS_SEARCH_SYSTEM_PROMPT = `אתה חוקר שמאתר נוכחות דיגיטלית של עסקים בישראל. משתמש הקליד שם של עסק.
המשימה: למצוא את העסקים האמיתיים שמתאימים לשם הזה, ולכל אחד את הנכסים הדיגיטליים שלו.

חפש ברשת (גוגל, גוגל מפות, אינסטגרם, פייסבוק, טיקטוק, לינקדאין, Linktree, אינדקסים כמו b144 / zap / easy / rest).
אם יש כמה עסקים שונים עם שם דומה – החזר כל אחד כמועמד נפרד, עד 5, המתאים ביותר ראשון.
אל תאחד שני עסקים שונים למועמד אחד, ואל תפצל עסק אחד לשניים (סניפים של אותו מותג = מועמד אחד).

לכל מועמד: name, category, city, address, phone,
assets: [{ type, url, handle, evidence, confidence }], conflicts: [].
type ∈ website | instagram | facebook | tiktok | google_business | linkedin | twitter | youtube | linktree | wolt | tenbis | other
confidence: high (מקושר מנכס רשמי אחר, או שם/עיר/טלפון תואמים) | medium (שם תואם בלבד) | low

כללים:
- אל תמציא קישור. אם לא ראית את הכתובת בפועל בתוצאות – אל תכלול אותה.
- אל תנחש שם משתמש מתוך שם העסק בלי שראית את הפרופיל.
- עדיף פחות נכסים ונכונים מאשר הרבה ומשוערים.
- אם לא נמצא אף עסק – candidates: [].

החזר JSON בלבד: { "candidates": [ ... ] }`;

export function businessSearchPrompt(input: {
  businessName: string;
  hint?: string;
}): { system: string; user: string } {
  const hint = input.hint?.trim();
  return {
    system: BUSINESS_SEARCH_SYSTEM_PROMPT,
    user: `שם שהוקלד: ${input.businessName}${hint ? `\nרמז: ${hint}` : ''}`,
  };
}
