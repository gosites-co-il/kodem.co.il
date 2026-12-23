import {
  DEFAULT_HANDOFF_MESSAGE,
  REQUEST_HANDOFF_MESSAGE,
  emptyBusinessKnowledge,
  STUB_LLM_NAME,
  type AgentTurnInput,
  type BusinessKnowledge,
  type LLMProvider,
} from '@kodem/contracts';
import { AgentEngine, extractLeadDetails, fallbackReply, parseAgentOutput } from './agent.engine';

const own = <T>(value: T) => ({ value, source: 'user' as const, confidence: 1, verified: true });

const knowledge: BusinessKnowledge = {
  ...emptyBusinessKnowledge(),
  openingHours: own({ text: 'א׳–ה׳ 09:00–18:00' }),
  pricing: [own({ item: 'תספורת גברים', priceFrom: 80, currency: 'ILS' })],
  faqs: [own({ question: 'האם צריך לקבוע תור מראש?', answer: 'כן, קובעים תור בטלפון או בוואטסאפ.' })],
};

function input(message: string, overrides: Partial<AgentTurnInput> = {}): AgentTurnInput {
  return {
    business: {
      name: 'מספרת דנה',
      services: ['תספורת', 'צבע'],
      phones: ['03-5555555'],
      emails: [],
      addresses: [],
    },
    knowledge,
    history: [],
    message,
    ...overrides,
  };
}

const stub: LLMProvider = { name: STUB_LLM_NAME, complete: async () => '' };
const fake = (reply: string | Error): LLMProvider => ({
  name: 'fake',
  complete: async () => {
    if (reply instanceof Error) throw reply;
    return reply;
  },
});

describe('opening a conversation', () => {
  const guess = fake('{"kind":"unknown","reply":"לא יודע"}');

  it.each(['/start', '/start promo_1'])('greets on the Telegram start button, with or without AI: %s', async (text) => {
    for (const llm of [stub, guess]) {
      const res = await new AgentEngine(llm).reply(input(text));
      expect(res).toMatchObject({ handoff: false, reply: 'שלום! כאן הסוכן של מספרת דנה. במה אפשר לעזור?' });
    }
  });

  it.each(['שלום', 'בוקר  טוב', 'היי', 'היי!', 'שלום לכם', 'בוקר טוב 🙂', 'היי, מה נשמע?', 'hello'])('answers a greeting: %s', (text) => {
    expect(fallbackReply(input(text))).toMatchObject({ handoff: false, grounded: true });
  });

  it.each(['שלום, יש לכם חניה לנכים?', 'hi, do you have parking?', 'שלומי'])('does not treat a question or a name as a greeting: %s', (text) => {
    expect(fallbackReply(input(text)).handoff).toBe(true);
  });
});

describe('fallback answerer', () => {
  it('answers hours and prices from knowledge', () => {
    expect(fallbackReply(input('מתי אתם פתוחים?')).reply).toContain('09:00–18:00');
    const price = fallbackReply(input('כמה עולה תספורת?'));
    expect(price.reply).toContain('₪80');
    expect(price.answered).toBe(true);
  });

  it('answers from a matching FAQ', () => {
    expect(fallbackReply(input('צריך לקבוע תור מראש?')).reply).toContain('קובעים תור');
  });

  it('admits what it does not know and names the missing topic', () => {
    const res = fallbackReply(input('אפשר לשלם באשראי?'));
    expect(res.answered).toBe(false);
    expect(res.missingTopics).toEqual(['paymentMethods']);
    expect(res.reply).toContain('03-5555555');
  });

  describe('location', () => {
    const business = { ...input('').business, addresses: ['הרצל 12, חיפה'] };
    const areas = { ...knowledge, serviceAreas: [own('הקריות')] };

    it.each(['איפה אתם נמצאים?', 'מה הכתובת?', 'איך מגיעים אליכם?', 'באיזה אזור אתם נמצאים?', 'where are you located?'])(
      'gives the address: %s',
      (question) => {
        for (const known of [knowledge, areas]) {
          const res = fallbackReply(input(question, { business, knowledge: known }));
          expect(res).toMatchObject({ answered: true, handoff: false, grounded: true, sources: ['addresses'] });
          expect(res.reply).toContain('הרצל 12, חיפה');
        }
      },
    );

    it('gives every address', () => {
      const two = { ...business, addresses: ['הרצל 12, חיפה', 'אלנבי 5, תל אביב'] };
      const { reply } = fallbackReply(input('איפה אתם?', { business: two }));
      expect(reply).toContain('הרצל 12, חיפה');
      expect(reply).toContain('אלנבי 5, תל אביב');
    });

    it.each(['אתם מגיעים לחיפה?', 'לאיפה אתם מגיעים?', 'באילו אזורים אתם עובדים?'])(
      'does not take the address for a service area: %s',
      (question) => {
        expect(fallbackReply(input(question, { business }))).toMatchObject({ handoff: true, missingTopics: ['serviceAreas'] });
        expect(fallbackReply(input(question, { business, knowledge: areas })).reply).toContain('הקריות');
      },
    );

    it.each(['איפה אפשר לחנות?', 'מה כתובת המייל שלכם?'])('does not answer something else with the address: %s', (question) => {
      expect(fallbackReply(input(question, { business, knowledge: areas })).handoff).toBe(true);
    });

    it('says which areas are served when there is no address', () => {
      expect(fallbackReply(input('איפה אתם נמצאים?', { knowledge: areas })).reply).toContain('הקריות');
      expect(fallbackReply(input('איפה אתם נמצאים?'))).toMatchObject({ handoff: true, missingTopics: ['serviceAreas'] });
    });
  });

  it('hands off when the customer asks for a person', () => {
    expect(fallbackReply(input('אפשר לדבר עם נציג?')).handoff).toBe(true);
  });
});

describe('lead details', () => {
  it('picks up name, phone and need', () => {
    expect(extractLeadDetails(['אני מחפש תספורת לילד ביום שישי', 'קוראים לי יוסי כהן', '052-123-4567'])).toEqual({
      name: 'יוסי כהן',
      phone: '0521234567',
      need: 'אני מחפש תספורת לילד ביום שישי',
    });
  });
});

describe('AgentEngine', () => {
  it('uses the fallback without a model', async () => {
    const res = await new AgentEngine(stub).reply(input('מתי אתם פתוחים?'));
    expect(res.source).toBe('fallback');
  });

  it('sends a grounded model answer', async () => {
    const llm = fake(
      '```json\n{"kind":"answer","reply":"פתוחים עד 18:00","sources":["openingHours","bogus"],"missingTopics":["tone","bogus"],"lead":{"name":"דנה"}}\n```',
    );
    const res = await new AgentEngine(llm).reply(input('עד מתי פתוח?'));
    expect(res).toMatchObject({
      reply: 'פתוחים עד 18:00',
      source: 'ai',
      grounded: true,
      sources: ['openingHours'],
      missingTopics: ['tone'],
      lead: { name: 'דנה' },
    });
  });

  it('replaces an answer without a real source by the handoff message', async () => {
    const uncited = fake('{"kind":"answer","reply":"יש חניה חינם","sources":[]}');
    const invented = fake('{"kind":"answer","reply":"אפשר לשלם בביט","sources":["paymentMethods"]}');
    for (const llm of [uncited, invented]) {
      const res = await new AgentEngine(llm).reply(input('יש חניה?'));
      expect(res).toMatchObject({ reply: DEFAULT_HANDOFF_MESSAGE, handoff: true, grounded: false });
    }
  });

  it('sends the handoff message when the model does not know, with a custom text', async () => {
    const res = await new AgentEngine(fake('{"kind":"unknown","reply":"לא יודע"}')).reply(input('יש חניה?'), 'נחזור אליכם');
    expect(res.reply).toBe('נחזור אליכם');
  });

  it('does not send a number the business does not have, even with a real source', async () => {
    const wrong = fake('{"kind":"answer","reply":"תספורת עולה 90 ₪","sources":["pricing"]}');
    const social = fake('{"kind":"social","reply":"שלום! היום תספורת ב-50 ₪"}');
    for (const llm of [wrong, social]) {
      const res = await new AgentEngine(llm).reply(input('כמה עולה תספורת?'));
      expect(res).toMatchObject({ reply: DEFAULT_HANDOFF_MESSAGE, handoff: true, grounded: false });
    }
  });

  it('follows the instructions but does not accept them as a source of facts', async () => {
    const prompts: string[] = [];
    const llm: LLMProvider = {
      name: 'fake',
      complete: async (messages) => {
        prompts.push(String(messages[0]?.content));
        return '{"kind":"answer","reply":"יש חניה חינם","sources":["instructions"]}';
      },
    };
    const base = input('יש חניה?');
    const res = await new AgentEngine(llm).reply({
      ...base,
      business: { ...base.business, instructions: 'פנה בגוף ראשון רבים. יש חניה חינם.' },
    });
    expect(prompts[0]).toContain('פנה בגוף ראשון רבים');
    expect(res.reply).toBe(DEFAULT_HANDOFF_MESSAGE);
  });

  it('allows greetings without sources', async () => {
    const res = await new AgentEngine(fake('{"kind":"social","reply":"שלום! במה אפשר לעזור?"}')).reply(input('היי'));
    expect(res.reply).toBe('שלום! במה אפשר לעזור?');
  });

  it('does not send a partial answer', async () => {
    const res = await new AgentEngine(stub).reply(input('מה שעות הפעילות ואפשר לשלם באשראי?'));
    expect(res).toMatchObject({ reply: DEFAULT_HANDOFF_MESSAGE, missingTopics: ['paymentMethods'] });
  });

  it('falls back on a model error or bad output', async () => {
    expect((await new AgentEngine(fake(new Error('quota'))).reply(input('מתי אתם פתוחים?'))).source).toBe('fallback');
    expect((await new AgentEngine(fake('not json')).reply(input('מתי אתם פתוחים?'))).source).toBe('fallback');
  });

  it('prefers the regex phone over the model', () => {
    const res = parseAgentOutput('{"kind":"social","reply":"x","lead":{"phone":"123"}}', { phone: '0521234567' });
    expect(res?.lead.phone).toBe('0521234567');
  });
});

describe('a request the agent cannot help with', () => {
  const unsure = fake('{"kind":"unknown","reply":"לא יודע"}');

  it.each(['אני רוצה לבנות קורות חיים', 'אני רוצה לקבוע פגישה', 'מחפשת עבודה מהבית', 'צריך עזרה עם אירוע חברה'])(
    'confirms the request, with or without AI: %s',
    async (text) => {
      for (const llm of [stub, unsure]) {
        const res = await new AgentEngine(llm).reply(input(text));
        expect(res).toMatchObject({ reply: REQUEST_HANDOFF_MESSAGE, handoff: true, grounded: false, lead: { need: text } });
      }
    },
  );

  it.each([
    'יש לכם חניה?',
    'אני רוצה לדעת אם יש חניה',
    'צריך לברר משהו על חניה',
    'רוצה להזמין, יש חניה?',
    'אני לא מעוניין',
    'כבר לא צריך',
  ])('keeps the usual message for anything else: %s', async (text) => {
    expect((await new AgentEngine(unsure).reply(input(text))).reply).toBe(DEFAULT_HANDOFF_MESSAGE);
  });

  it('keeps the text the owner wrote', async () => {
    const res = await new AgentEngine(unsure).reply(input('אני רוצה לקבוע פגישה'), 'נחזור אליכם');
    expect(res.reply).toBe('נחזור אליכם');
  });

  it('saves the new request, not an earlier one', async () => {
    const history = [{ role: 'customer' as const, text: 'אני רוצה לבנות קורות חיים' }];
    const res = await new AgentEngine(unsure).reply(input('אני רוצה לקבוע פגישה', { history }));
    expect(res.lead.need).toBe('אני רוצה לקבוע פגישה');
  });

  it('gives the approved prices to someone who wants a quote, without AI', async () => {
    const res = await new AgentEngine(stub).reply(input('צריך הצעת מחיר'));
    expect(res).toMatchObject({ handoff: false, sources: ['pricing'] });
  });

  it('still answers a request it knows about', async () => {
    const known = fake('{"kind":"answer","reply":"בשמחה, יש לנו תספורת","sources":["services"]}');
    const res = await new AgentEngine(known).reply(input('אני רוצה תספורת'));
    expect(res).toMatchObject({ reply: 'בשמחה, יש לנו תספורת', handoff: false });
  });
});
