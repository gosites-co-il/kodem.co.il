import { betterName } from './agent-settings-repository';

describe('betterName', () => {
  it.each([
    ['איש קשר', 'דני', 'דני'],
    ['@yossi', 'יוסי', 'יוסי'],
    ['Roee', 'רועי עובדיה', 'רועי עובדיה'],
    ['Roee', 'רועי', undefined],
    ['דנה לוי', 'דנה כהן', undefined],
    ['דנה', undefined, undefined],
  ])('%s + %s', (current, given, expected) => {
    expect(betterName(current, given)).toBe(expected);
  });
});
