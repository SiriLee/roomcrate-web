import { describe, expect, it } from 'vitest';

import type { CreatedRoom } from './types';
import { formatHostExport, hostExportFileName } from './host-export';

const room: CreatedRoom = {
  inviteCode: 'K7Q2M9',
  hostToken: 'host-token-sensitive',
  createdAt: '2026-12-18T03:00:00Z',
  expiresAt: '2026-12-19T03:00:00Z',
};

describe('host credential export', () => {
  it('formats only the invite code, host token and storage warning', () => {
    const text = formatHostExport(room);

    expect(text).toContain('K7Q2M9');
    expect(text).toContain('host-token-sensitive');
    expect(text).toContain('只用于删除条目/关房');
    expect(text).toContain('不要发给房间成员');
    expect(text).not.toContain('<');
    expect(text).not.toContain('2026-12-18');
  });

  it('uses a plain-text host credential filename', () => {
    expect(hostExportFileName('K7Q2M9')).toBe('roomcrate-host-K7Q2M9.txt');
  });
});
