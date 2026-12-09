import { extractJson, parseStructuredOutput } from './llm';
import type { LLMProvider } from './llm';
import { withUsageMeter } from './metered-llm';
import { StubLLMProvider } from './stub-llm';

function provider(): LLMProvider & { calls: number } {
  return {
    name: 'openai',
    calls: 0,
    async complete() {
      this.calls += 1;
      return '{"ok":true}';
    },
  };
}

describe('withUsageMeter', () => {
  it('meters each real call before making it', async () => {
    const inner = provider();
    const meter = jest.fn().mockResolvedValue(undefined);
    const llm = withUsageMeter(inner, meter);

    await llm.complete([{ role: 'user', content: 'a' }]);
    await llm.complete([{ role: 'user', content: 'b' }]);

    expect(meter).toHaveBeenCalledTimes(2);
    expect(inner.calls).toBe(2);
    expect(llm.name).toBe('openai');
  });

  it('does not call the model when the meter refuses', async () => {
    const inner = provider();
    const llm = withUsageMeter(inner, async () => {
      throw new Error('Usage limit exceeded for ai_requests');
    });

    await expect(llm.complete([])).rejects.toThrow('Usage limit exceeded');
    expect(inner.calls).toBe(0);
  });

  it('passes the stub through unmetered', async () => {
    const stub = new StubLLMProvider();
    const meter = jest.fn();
    expect(withUsageMeter(stub, meter)).toBe(stub);
    await stub.complete([]);
    expect(meter).not.toHaveBeenCalled();
  });
});

describe('structured output parsing', () => {
  const isGreeting = (v: unknown): v is { greeting: string } =>
    typeof v === 'object' &&
    v !== null &&
    typeof (v as { greeting?: unknown }).greeting === 'string';

  it('extracts JSON from fences and surrounding prose', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure! {"a":2} hope this helps')).toEqual({ a: 2 });
    expect(extractJson('no json here')).toBeNull();
  });

  it('accepts only output that passes the guard', () => {
    expect(parseStructuredOutput('{"greeting":"שלום"}', isGreeting)).toEqual({
      greeting: 'שלום',
    });
    expect(parseStructuredOutput('{"greeting":5}', isGreeting)).toBeNull();
    expect(parseStructuredOutput('oops', isGreeting)).toBeNull();
  });
});
