import { describe, expect, it } from 'vitest';

import { formatBytes, formatDateTime, formatMessageTime } from './format';

describe('formatBytes', () => {
  it('renders byte counts and binary units with short decimal precision', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1024)).toBe('1 KiB');
    expect(formatBytes(1536)).toBe('1.5 KiB');
    expect(formatBytes(1048576)).toBe('1 MiB');
  });
});

describe('formatDateTime', () => {
  it('formats a valid RFC3339 UTC timestamp in local time for the active locale', () => {
    const iso = '2026-12-18T03:05:00Z';
    const expectedZh = new Intl.DateTimeFormat('zh-CN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
    const expectedEn = new Intl.DateTimeFormat('en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));

    expect(formatDateTime(iso, 'zh-CN')).toBe(expectedZh);
    expect(formatDateTime(iso, 'en')).toBe(expectedEn);
    expect(formatDateTime(iso, 'zh-CN')).not.toBe(iso);
  });

  it('returns an invalid timestamp unchanged without throwing', () => {
    expect(formatDateTime('not-a-timestamp', 'zh-CN')).toBe('not-a-timestamp');
  });
});

describe('formatMessageTime', () => {
  it('uses the active locale while keeping a 24-hour clock', () => {
    const iso = '2026-12-18T03:05:00Z';
    const expected = new Intl.DateTimeFormat('en', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(iso));

    expect(formatMessageTime(iso, 'en')).toBe(expected);
    expect(formatMessageTime(iso, 'zh-CN')).toMatch(/^\d{2}:\d{2}$/);
  });

  it('uses a neutral placeholder for an invalid timestamp', () => {
    expect(formatMessageTime('not-a-timestamp', 'zh-CN')).toBe('--:--');
  });
});
