import { describe, expect, it } from 'vitest';

import { normalizeInviteCode } from './invite-code';

describe('normalizeInviteCode', () => {
  it('trims, uppercases ASCII, and applies Crockford substitutions', () => {
    expect(normalizeInviteCode('  k7q2m9  ')).toBe('K7Q2M9');
    expect(normalizeInviteCode('o1l2i3')).toBe('011213');
  });

  it.each([
    'K7Q2M',
    'K7Q2M9X',
    'U7Q2M9',
    'K7 2M9',
    'ſ7Q2M9',
    'ı7Q2M9',
    'K7Q2M9',
    'Ｋ7Q2M9',
    '',
  ])('rejects invalid or non-ASCII input %j', (input) => {
    expect(normalizeInviteCode(input)).toBeNull();
  });
});
