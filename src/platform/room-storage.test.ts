import { describe, expect, it } from 'vitest';

import { createLocalRoomStorage } from './room-storage';

class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>();
  failGet = false;
  failSet = false;

  get length(): number {
    return this.data.size;
  }

  clear(): void {
    this.data.clear();
  }

  getItem(key: string): string | null {
    if (this.failGet) {
      throw new DOMException('storage read denied', 'SecurityError');
    }
    return this.data.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.failSet) {
      throw new DOMException('quota exceeded', 'QuotaExceededError');
    }
    this.data.set(key, value);
  }

  keys(): string[] {
    return [...this.data.keys()];
  }
}

describe('LocalRoomStorage records', () => {
  it('saves, normalizes, lists and finds rooms, and replaces duplicates', () => {
    const storage = new MemoryStorage();
    const rooms = createLocalRoomStorage(storage);

    expect(rooms.listRooms()).toEqual([]);
    expect(rooms.saveRoom({ inviteCode: 'k7q2m9', hostToken: 'h1' })).toBe(true);
    expect(
      rooms.saveRoom({ inviteCode: 'ABCD12', hostToken: null }),
    ).toBe(true);
    expect(rooms.listRooms()).toEqual([
      { inviteCode: 'K7Q2M9', hostToken: 'h1' },
      { inviteCode: 'ABCD12', hostToken: null },
    ]);
    expect(rooms.findByCode('k7q2m9')).toEqual({
      inviteCode: 'K7Q2M9',
      hostToken: 'h1',
    });

    expect(rooms.saveRoom({ inviteCode: 'K7Q2M9', hostToken: 'h2' })).toBe(true);
    expect(rooms.listRooms()).toEqual([
      { inviteCode: 'K7Q2M9', hostToken: 'h2' },
      { inviteCode: 'ABCD12', hostToken: null },
    ]);
  });

  it('treats removing an absent record as success and removes an existing one', () => {
    const storage = new MemoryStorage();
    const rooms = createLocalRoomStorage(storage);

    expect(rooms.removeRoom('K7Q2M9')).toBe(true);
    rooms.saveRoom({ inviteCode: 'K7Q2M9', hostToken: 'h1' });
    expect(rooms.removeRoom('K7Q2M9')).toBe(true);
    expect(rooms.listRooms()).toEqual([]);
    expect(rooms.findByCode('K7Q2M9')).toBeNull();
  });

  it('ignores corrupt JSON and invalid stored entries while keeping valid ones', () => {
    const corrupt = new MemoryStorage();
    corrupt.setItem('roomcrate.rooms.v1', 'not json');
    expect(createLocalRoomStorage(corrupt).listRooms()).toEqual([]);

    const mixed = new MemoryStorage();
    mixed.setItem(
      'roomcrate.rooms.v1',
      JSON.stringify([
        { inviteCode: 'k7q2m9', hostToken: 'h1' },
        { inviteCode: 123, hostToken: null },
        { inviteCode: 'BAD', hostToken: null },
        { inviteCode: 'ABCD12', hostToken: 42 },
        { inviteCode: 'WXYZ89', hostToken: null, extra: 'ignored' },
      ]),
    );
    expect(createLocalRoomStorage(mixed).listRooms()).toEqual([
      { inviteCode: 'K7Q2M9', hostToken: 'h1' },
      { inviteCode: 'WXYZ89', hostToken: null },
    ]);
  });

  it('rejects saveRoom with an invalid runtime hostToken without changing stored records', () => {
    const storage = new MemoryStorage();
    const rooms = createLocalRoomStorage(storage);
    rooms.saveRoom({ inviteCode: 'K7Q2M9', hostToken: 'h1' });

    expect(
      rooms.saveRoom({
        inviteCode: 'ABCD12',
        hostToken: undefined as unknown as string | null,
      }),
    ).toBe(false);
    expect(
      rooms.saveRoom({
        inviteCode: 'WXYZ89',
        hostToken: 42 as unknown as string | null,
      }),
    ).toBe(false);
    expect(
      rooms.saveRoom({
        inviteCode: 'K7Q2M9',
        hostToken: undefined as unknown as string | null,
      }),
    ).toBe(false);

    expect(rooms.listRooms()).toEqual([
      { inviteCode: 'K7Q2M9', hostToken: 'h1' },
    ]);
    expect(rooms.findByCode('K7Q2M9')).toEqual({
      inviteCode: 'K7Q2M9',
      hostToken: 'h1',
    });
    expect(storage.getItem('roomcrate.rooms.v1')).not.toContain('ABCD12');
    expect(storage.getItem('roomcrate.rooms.v1')).not.toContain('WXYZ89');
  });

  it('deduplicates corrupted repeated invite-code records on reads and storage operations', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      'roomcrate.rooms.v1',
      JSON.stringify([
        { inviteCode: 'k7q2m9', hostToken: 'first-token' },
        { inviteCode: 'K7Q2M9', hostToken: 'duplicate-token' },
        { inviteCode: 'ABCD12', hostToken: null },
        { inviteCode: 'ABCD12', hostToken: 'another-duplicate' },
      ]),
    );
    const rooms = createLocalRoomStorage(storage);

    expect(rooms.listRooms()).toEqual([
      { inviteCode: 'K7Q2M9', hostToken: 'first-token' },
      { inviteCode: 'ABCD12', hostToken: null },
    ]);
    expect(rooms.findByCode('k7q2m9')).toEqual({
      inviteCode: 'K7Q2M9',
      hostToken: 'first-token',
    });
    expect(rooms.findByCode('ABCD12')).toEqual({
      inviteCode: 'ABCD12',
      hostToken: null,
    });

    expect(rooms.saveRoom({ inviteCode: 'K7Q2M9', hostToken: 'h4' })).toBe(true);
    expect(rooms.listRooms()).toEqual([
      { inviteCode: 'K7Q2M9', hostToken: 'h4' },
      { inviteCode: 'ABCD12', hostToken: null },
    ]);
    expect(rooms.removeRoom('ABCD12')).toBe(true);
    expect(rooms.listRooms()).toEqual([
      { inviteCode: 'K7Q2M9', hostToken: 'h4' },
    ]);
  });

  it('writes only room records and the sender label keys', () => {
    const storage = new MemoryStorage();
    const rooms = createLocalRoomStorage(storage);

    rooms.saveRoom({ inviteCode: 'K7Q2M9', hostToken: 'h1' });
    rooms.setSenderLabel('Alice');

    expect(storage.keys().sort()).toEqual([
      'roomcrate.rooms.v1',
      'roomcrate.senderLabel.v1',
    ]);
    expect(storage.getItem('roomcrate.rooms.v1')).not.toContain('entries');
    expect(storage.getItem('roomcrate.rooms.v1')).not.toContain('files');
    expect(storage.getItem('roomcrate.rooms.v1')).not.toContain('text');
  });
});

describe('LocalRoomStorage sender label', () => {
  it('round-trips the local label and defaults to an empty string', () => {
    const rooms = createLocalRoomStorage(new MemoryStorage());

    expect(rooms.getSenderLabel()).toBe('');
    expect(rooms.setSenderLabel('  Alice  ')).toBe(true);
    expect(rooms.getSenderLabel()).toBe('  Alice  ');
    expect(rooms.setSenderLabel('')).toBe(true);
    expect(rooms.getSenderLabel()).toBe('');
  });
});

describe('LocalRoomStorage failures and unavailable storage', () => {
  it('returns false on storage exceptions without losing readable records', () => {
    const storage = new MemoryStorage();
    const rooms = createLocalRoomStorage(storage);
    rooms.saveRoom({ inviteCode: 'K7Q2M9', hostToken: 'h1' });

    storage.failSet = true;
    expect(rooms.saveRoom({ inviteCode: 'ABCD12', hostToken: null })).toBe(false);
    expect(rooms.setSenderLabel('Alice')).toBe(false);
    expect(rooms.listRooms()).toEqual([
      { inviteCode: 'K7Q2M9', hostToken: 'h1' },
    ]);

    storage.failSet = true;
    expect(rooms.removeRoom('K7Q2M9')).toBe(false);
    expect(rooms.findByCode('K7Q2M9')).not.toBeNull();

    storage.failSet = false;
    storage.failGet = true;
    expect(rooms.listRooms()).toEqual([]);
    expect(rooms.findByCode('K7Q2M9')).toBeNull();
    expect(rooms.getSenderLabel()).toBe('');
    expect(rooms.saveRoom({ inviteCode: 'ABCD12', hostToken: null })).toBe(false);
    expect(rooms.removeRoom('ABCD12')).toBe(false);
    storage.failSet = true;
    expect(rooms.setSenderLabel('Alice')).toBe(false);
  });

  it('returns a safe empty adapter when localStorage is unavailable', () => {
    const rooms = createLocalRoomStorage(null);

    expect(rooms.listRooms()).toEqual([]);
    expect(rooms.findByCode('K7Q2M9')).toBeNull();
    expect(rooms.getSenderLabel()).toBe('');
    expect(rooms.saveRoom({ inviteCode: 'K7Q2M9', hostToken: 'h1' })).toBe(false);
    expect(rooms.removeRoom('K7Q2M9')).toBe(false);
    expect(rooms.setSenderLabel('Alice')).toBe(false);
  });
});
