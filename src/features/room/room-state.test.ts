import { describe, expect, it } from 'vitest';

import { RoomCrateError } from '../../api/errors';
import type {
  Entry,
  FileEntry,
  RoomSnapshot,
  TextEntry,
} from '../../domain/types';
import {
  initialRoomState,
  roomReducer,
  type RoomState,
} from './room-state';

function textEntry(id: string, seq: number, text = `text-${id}`): TextEntry {
  return {
    id,
    seq,
    kind: 'text',
    createdAt: '2026-12-18T03:00:00Z',
    senderLabel: null,
    sourceIp: '192.168.1.10',
    text,
  };
}

function fileEntry(id: string, seq: number): FileEntry {
  return {
    id,
    seq,
    kind: 'file',
    createdAt: '2026-12-18T03:00:00Z',
    senderLabel: null,
    sourceIp: '192.168.1.10',
    file: {
      name: 'photo.png',
      size: 10,
      mime: 'image/png',
      previewable: true,
      url: `/api/v1/files/${id}`,
    },
  };
}

const snapshot: RoomSnapshot = {
  room: {
    createdAt: '2026-12-18T03:00:00Z',
    expiresAt: '2026-12-19T03:00:00Z',
  },
  entries: [textEntry('e_two', 2), textEntry('e_one', 1)],
};

function apiError(
  code: string,
  status: number,
  retryAfterSeconds: number | null = null,
): RoomCrateError {
  return new RoomCrateError({
    kind: 'api',
    status,
    code,
    message: `server-${code}`,
    retryAfterSeconds,
  });
}

describe('initialRoomState', () => {
  it('sorts initial entries and starts with clean flags', () => {
    const state = initialRoomState(snapshot);

    expect(state.entries.map((entry) => entry.seq)).toEqual([1, 2]);
    expect(state.room).toEqual(snapshot.room);
    expect(state.refreshing).toBe(false);
    expect(state.refreshError).toBeNull();
    expect(state.unavailable).toBe(false);
    expect(state.hostInvalid).toBe(false);
    expect(state.closed).toBe(false);
  });
});

describe('roomReducer snapshot and failure actions', () => {
  it('replaces entries and clears refresh error without losing room times', () => {
    const prior: RoomState = {
      ...initialRoomState(snapshot),
      refreshError: apiError('invalid_request', 400),
      refreshing: true,
    };
    const replacement: RoomSnapshot = {
      room: {
        createdAt: '2026-12-18T04:00:00Z',
        expiresAt: '2026-12-19T04:00:00Z',
      },
      entries: [fileEntry('e_file', 4)],
    };

    const next = roomReducer(prior, {
      type: 'snapshot-replaced',
      snapshot: replacement,
      replay: [],
    });

    expect(next.room).toEqual(replacement.room);
    expect(next.entries).toEqual(replacement.entries);
    expect(next.refreshing).toBe(false);
    expect(next.refreshError).toBeNull();
    expect(next.unavailable).toBe(false);
  });

  it('replays local mutations over the replacement snapshot in order', () => {
    const prior = initialRoomState(snapshot);
    const added = textEntry('e_three', 3);

    const next = roomReducer(prior, {
      type: 'snapshot-replaced',
      snapshot,
      replay: [
        { kind: 'upsert-entry', entry: added },
        { kind: 'remove-entry', entryId: 'e_one' },
      ],
    });

    expect(next.entries.map((entry) => entry.id)).toEqual(['e_two', 'e_three']);
  });

  it.each([
    new RoomCrateError({ kind: 'network', message: 'offline' }),
    apiError('rate_limited', 429, 7),
    apiError('server_busy', 503, 3),
  ])('keeps entries on non-terminal refresh failure %#', (error) => {
    const prior: RoomState = {
      ...initialRoomState(snapshot),
      refreshing: true,
    };

    const next = roomReducer(prior, { type: 'refresh-failed', error });

    expect(next.entries).toEqual(prior.entries);
    expect(next.refreshError).toBe(error);
    expect(next.refreshing).toBe(false);
    expect(next.unavailable).toBe(false);
  });

  it('marks unavailable only for room_not_found and keeps the current entries', () => {
    const prior: RoomState = {
      ...initialRoomState(snapshot),
      refreshing: true,
    };
    const error = apiError('room_not_found', 404);

    const next = roomReducer(prior, { type: 'refresh-failed', error });

    expect(next.unavailable).toBe(true);
    expect(next.refreshError).toBe(error);
    expect(next.entries).toEqual(prior.entries);
  });
});

describe('roomReducer host and closed states', () => {
  it('marks only hostInvalid for an invalid management token', () => {
    const prior = initialRoomState(snapshot);

    const next = roomReducer(prior, { type: 'host-invalid' });

    expect(next.hostInvalid).toBe(true);
    expect(next.unavailable).toBe(false);
    expect(next.entries).toEqual(prior.entries);
  });

  it('rejects local mutations once the room is unavailable', () => {
    const prior: RoomState = {
      ...initialRoomState(snapshot),
      unavailable: true,
    };

    const next = roomReducer(prior, {
      type: 'local-mutation',
      mutation: { kind: 'remove-entry', entryId: 'e_one' },
    });

    expect(next.entries).toEqual(prior.entries);
  });

  it('keeps unavailable terminal when an older in-flight snapshot arrives', () => {
    const prior: RoomState = {
      ...initialRoomState(snapshot),
      unavailable: true,
      refreshError: apiError('room_not_found', 404),
    };

    const next = roomReducer(prior, {
      type: 'snapshot-replaced',
      snapshot: {
        room: snapshot.room,
        entries: [textEntry('e_stale', 3)],
      },
      replay: [{ kind: 'upsert-entry', entry: textEntry('e_replayed', 4) }],
    });

    expect(next).toBe(prior);
    expect(next.unavailable).toBe(true);
    expect(next.entries).toEqual(prior.entries);
  });

  it('closes the room and ignores later mutations, refreshes, and snapshots', () => {
    const prior: RoomState = {
      ...initialRoomState(snapshot),
      refreshing: true,
    };

    const closed = roomReducer(prior, { type: 'room-closed' });

    expect(closed.closed).toBe(true);
    expect(closed.unavailable).toBe(true);
    expect(closed.refreshing).toBe(false);

    const afterMutation = roomReducer(closed, {
      type: 'local-mutation',
      mutation: { kind: 'remove-entry', entryId: 'e_one' },
    });
    const afterRefresh = roomReducer(closed, { type: 'refresh-started' });
    const afterSnapshot = roomReducer(closed, {
      type: 'snapshot-replaced',
      snapshot: { room: snapshot.room, entries: [] },
      replay: [{ kind: 'remove-entry', entryId: 'e_one' }],
    });

    expect(afterMutation.entries).toEqual(closed.entries);
    expect(afterRefresh).toBe(closed);
    expect(afterSnapshot).toBe(closed);
  });

  it('does not mutate entries while applying a local mutation on a live room', () => {
    const prior = initialRoomState(snapshot);
    const added: Entry = textEntry('e_three', 3);

    const next = roomReducer(prior, {
      type: 'local-mutation',
      mutation: { kind: 'upsert-entry', entry: added },
    });

    expect(next.entries.map((entry) => entry.seq)).toEqual([1, 2, 3]);
    expect(prior.entries).toHaveLength(2);
    expect(next).not.toBe(prior);
  });
});
