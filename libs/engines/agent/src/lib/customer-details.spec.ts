import { askForDetails, detailsReply, notAskedIn, readCustomerDetails } from './customer-details';

const all = ['name', 'phone', 'email'] as const;

describe('readCustomerDetails', () => {
  it.each([
    ['דני כהן, 050-1234567', { name: 'דני כהן', phone: '0501234567' }],
    ['דני 0501234567', { name: 'דני', phone: '0501234567' }],
    ['קוראים לי דני והטלפון 050 123 4567', { name: 'דני', phone: '0501234567' }],
    ['זה דני', { name: 'דני' }],
    ['השם שלי הוא רותי לוי', { name: 'רותי לוי' }],
    ['הטלפון שלי 03-5555555', { phone: '035555555' }],
    ['דני כהן\n050-1234567\nDani.Cohen@example.co.il', { name: 'דני כהן', phone: '0501234567', email: 'dani.cohen@example.co.il' }],
    ['המייל שלי dani@example.com', { email: 'dani@example.com' }],
    ['דני כהן, אימייל: dani@example.com.', { name: 'דני כהן', email: 'dani@example.com' }],
    ['+44 7700 900123', { phone: '+447700900123' }],
  ])('reads "%s"', (text, expected) => {
    expect(readCustomerDetails([text], all)).toEqual(expected);
  });

  it('joins details sent in separate messages', () => {
    expect(readCustomerDetails(['דני', '050-1234567'], all)).toEqual({ name: 'דני', phone: '0501234567' });
  });

  it.each(['תודה', 'אוקיי תודה רבה', 'לא רוצה', 'מתי תחזרו אליי?', 'כמה עולה תספורת', 'יש לכם חניה?', '👍', 'כן', 'אני ממהר', 'זה דחוף', 'בוקר טוב'])(
    'does not take "%s" for a name',
    (text) => {
      expect(readCustomerDetails([text], all)).toEqual({});
    },
  );

  it('reads only what was asked for', () => {
    expect(readCustomerDetails(['דני 0501234567'], ['phone'])).toEqual({ phone: '0501234567' });
  });
});

describe('what the agent writes', () => {
  it('asks only for what is missing', () => {
    expect(askForDetails(['name', 'phone', 'email'])).toBe('כדי שנוכל לחזור אליכם, כתבו לנו בבקשה שם מלא, מספר טלפון ואימייל.');
    expect(askForDetails(['name', 'email'])).toBe('כדי שנוכל לחזור אליכם, כתבו לנו בבקשה שם מלא ואימייל.');
    expect(askForDetails(['phone'])).toBe('כדי שנוכל לחזור אליכם, כתבו לנו בבקשה מספר טלפון.');
  });

  it('knows what the owner already asks for in the handoff text', () => {
    expect(notAskedIn('השאירו שם וטלפון ונחזור', ['name', 'phone', 'email'])).toEqual(['email']);
    expect(notAskedIn('הפנייה הועברה לנציג', ['name', 'phone'])).toEqual(['name', 'phone']);
  });

  it('thanks by first name, and asks for the part still missing', () => {
    expect(detailsReply('דני כהן', [])).toBe('תודה דני, הפרטים נרשמו. נציג יחזור אליכם בהקדם.');
    expect(detailsReply('דני', ['phone', 'email'])).toBe('תודה דני. אפשר גם מספר טלפון ואימייל?');
    expect(detailsReply(undefined, ['name'])).toBe('תודה. אפשר גם שם מלא?');
  });
});
