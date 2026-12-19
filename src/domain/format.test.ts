import { describe, expect, it } from 'vitest';

import { formatBytes, formatDateTime } from './format';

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
  it('formats a valid RFC3339 UTC timestamp in local time', () => {
    const iso = '2026-12-18T03:05:00Z';
    const expected = new Intl.DateTimeFormat('zh-CN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));

    expect(formatDateTime(iso)).toBe(expected);
    expect(formatDateTime(iso)).not.toBe(iso);
  });

  it('returns an invalid timestamp unchanged without throwing', () => {
    expect(formatDateTime('not-a-timestamp')).toBe('not-a-timestamp');
  });
});
