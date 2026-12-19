import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi, type Mock } from 'vitest';

import type { RoomApi } from '../../api/room-api';
import { RoomCrateError } from '../../api/errors';
import type {
  Entry,
  FileEntry,
  FileInfo,
  RoomSnapshot,
  TextEntry,
} from '../../domain/types';
import { useRoomController } from './useRoomController';

type MockedRoomApi = RoomApi & { [K in keyof RoomApi]: Mock };

function createFakeApi(
  overrides: Partial<{ [K in keyof RoomApi]: Mock }> = {},
): MockedRoomApi {
  const base = {
    createRoom: vi.fn(),
    getSnapshot: vi.fn(),
    sendText: vi.fn(),
    uploadFile: vi.fn(),
    deleteEntry: vi.fn(),
    closeRoom: vi.fn(),
    downloadFile: vi.fn(),
  };
  return { ...base, ...overrides } as unknown as MockedRoomApi;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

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
    file: fileInfo(id),
  };
}

function fileInfo(id: string): FileInfo {
  return {
    name: 'report.pdf',
    size: 10,
    mime: 'application/pdf',
    previewable: false,
    url: `/api/v1/files/${id}`,
  };
}

function snapshotWith(entries: Entry[]): RoomSnapshot {
  return {
    room: {
      createdAt: '2026-12-18T03:00:00Z',
      expiresAt: '2026-12-19T03:00:00Z',
    },
    entries,
  };
}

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

describe('useRoomController basic identity and refresh', () => {
  it('does not request anything on mount and passes inviteCode to room operations', async () => {
    const api = createFakeApi();
    const initial = snapshotWith([textEntry('e_old', 1)]);
    const added = textEntry('e_new', 2);
    const uploaded = fileEntry('e_file', 3);
    const addedBlob = new Blob(['downloaded']);
    api.getSnapshot.mockResolvedValue(initial);
    api.sendText.mockResolvedValue(added);
    api.uploadFile.mockResolvedValue(uploaded);
    api.downloadFile.mockResolvedValue(addedBlob);

    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, 'host-token'),
    );

    expect(api.getSnapshot).not.toHaveBeenCalled();
    expect(api.sendText).not.toHaveBeenCalled();

    let sent: Entry | null = null;
    let uploadedResult: Entry | null = null;
    let downloaded: Blob | null = null;
    await act(async () => {
      const sendResult = await result.current.sendText('hello', 'Alice');
      if (sendResult.ok) sent = sendResult.value;
      const uploadResult = await result.current.uploadFile(
        new File(['x'], 'x.pdf'),
        null,
      );
      if (uploadResult.ok) uploadedResult = uploadResult.value;
      const downloadResult = await result.current.downloadFile(
        fileEntry('e_file', 3),
      );
      if (downloadResult.ok) downloaded = downloadResult.value;
    });

    expect(api.sendText).toHaveBeenCalledWith('K7Q2M9', 'hello', 'Alice');
    expect(api.uploadFile).toHaveBeenCalledWith(
      'K7Q2M9',
      expect.any(File),
      null,
    );
    expect(api.downloadFile).toHaveBeenCalledWith(
      'K7Q2M9',
      fileInfo('e_file'),
    );
    expect(sent).toEqual(added);
    expect(uploadedResult).toEqual(uploaded);
    expect(downloaded).toBe(addedBlob);
  });

  it('replaces the list on refresh and coalesces repeated refresh calls', async () => {
    const pending = deferred<RoomSnapshot>();
    const api = createFakeApi({ getSnapshot: vi.fn(() => pending.promise) });
    const initial = snapshotWith([textEntry('e_old', 1)]);
    const replacement = snapshotWith([
      textEntry('e_new_two', 2),
      textEntry('e_new_one', 1),
    ]);
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, null),
    );

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = result.current.refresh();
      second = result.current.refresh();
    });
    expect(api.getSnapshot).toHaveBeenCalledTimes(1);
    expect(api.getSnapshot).toHaveBeenCalledWith('K7Q2M9');
    expect(result.current.state.refreshing).toBe(true);

    await act(async () => {
      pending.resolve(replacement);
      await Promise.all([first, second]);
    });

    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_new_one',
      'e_new_two',
    ]);
    expect(result.current.state.refreshing).toBe(false);
    expect(result.current.state.refreshError).toBeNull();
  });
});

describe('useRoomController text and upload flows', () => {
  it('upserts a successful send and returns failure without retrying', async () => {
    const api = createFakeApi();
    const initial = snapshotWith([textEntry('e_first', 1)]);
    const sentEntry = textEntry('e_sent', 2);
    api.sendText.mockResolvedValueOnce(sentEntry);
    api.sendText.mockRejectedValueOnce(apiError('content_too_large', 413));
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, null),
    );

    const outcome: { error: RoomCrateError | null } = { error: null };
    await act(async () => {
      const ok = await result.current.sendText('hello', null);
      expect(ok).toEqual({ ok: true, value: sentEntry });
      const failed = await result.current.sendText('too big', null);
      if (!failed.ok) outcome.error = failed.error;
    });

    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_first',
      'e_sent',
    ]);
    expect(outcome.error?.code).toBe('content_too_large');
    expect(api.sendText).toHaveBeenCalledTimes(2);
  });

  it('marks the room unavailable when sending gets room_not_found', async () => {
    const api = createFakeApi();
    api.sendText.mockRejectedValue(apiError('room_not_found', 404));
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', snapshotWith([textEntry('e_one', 1)]), null),
    );

    await act(async () => {
      const sendResult = await result.current.sendText('hello', null);
      expect(sendResult.ok).toBe(false);
    });

    expect(result.current.state.unavailable).toBe(true);
    expect(result.current.state.entries).toHaveLength(1);
  });

  it('does not show uploads until commit and marks unavailable on upload 404', async () => {
    const api = createFakeApi();
    const initial = snapshotWith([textEntry('e_first', 1)]);
    const uploaded = fileEntry('e_file', 2);
    api.uploadFile.mockResolvedValueOnce(uploaded);
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, null),
    );

    await act(async () => {
      const uploadResult = await result.current.uploadFile(
        new File(['x'], 'x.pdf'),
        null,
      );
      expect(uploadResult).toEqual({ ok: true, value: uploaded });
    });
    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_first',
    ]);

    act(() => {
      result.current.commitUploadedEntries([uploaded]);
    });
    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_first',
      'e_file',
    ]);

    api.uploadFile.mockRejectedValueOnce(apiError('room_not_found', 404));
    await act(async () => {
      const failed = await result.current.uploadFile(
        new File(['y'], 'y.pdf'),
        null,
      );
      expect(failed.ok).toBe(false);
    });
    expect(result.current.state.unavailable).toBe(true);
  });

  it('normalizes unexpected thrown values into RoomCrateError failures', async () => {
    const api = createFakeApi();
    api.sendText.mockRejectedValue(new Error('unexpected bug'));
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', snapshotWith([]), null),
    );

    const outcome: { error: RoomCrateError | null } = { error: null };
    await act(async () => {
      const sendResult = await result.current.sendText('hello', null);
      if (!sendResult.ok) outcome.error = sendResult.error;
    });

    expect(outcome.error).toBeInstanceOf(RoomCrateError);
    expect(outcome.error?.kind).toBe('invalid_response');
    expect(result.current.state.unavailable).toBe(false);
  });
});

describe('useRoomController host operations and close', () => {
  it('deletes an entry, removes entry_not_found locally, and keeps entries on hostInvalid', async () => {
    const api = createFakeApi();
    const initial = snapshotWith([
      textEntry('e_one', 1),
      textEntry('e_two', 2),
    ]);
    api.deleteEntry.mockResolvedValueOnce(undefined);
    api.deleteEntry.mockRejectedValueOnce(apiError('entry_not_found', 404));
    api.deleteEntry.mockRejectedValueOnce(apiError('invalid_host_token', 403));
    api.sendText.mockResolvedValue(textEntry('e_three', 3));
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, 'host-token'),
    );

    await act(async () => {
      expect(await result.current.deleteEntry('e_one')).toEqual({
        ok: true,
        value: undefined,
      });
      const missing = await result.current.deleteEntry('e_two');
      expect(missing.ok).toBe(false);
      const invalid = await result.current.deleteEntry('e_three');
      expect(invalid.ok).toBe(false);
    });

    expect(api.deleteEntry).toHaveBeenCalledWith('host-token', 'e_one');
    expect(result.current.state.entries).toEqual([]);
    expect(result.current.state.hostInvalid).toBe(true);
    expect(result.current.state.unavailable).toBe(false);

    await act(async () => {
      expect((await result.current.sendText('still allowed', null)).ok).toBe(true);
    });
    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_three',
    ]);

    const beforeMissingTokenCall = api.deleteEntry.mock.calls.length;
    const noToken = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, null),
    );
    await act(async () => {
      const failed = await noToken.result.current.deleteEntry('e_one');
      expect(failed.ok).toBe(false);
    });
    expect(api.deleteEntry.mock.calls.length).toBe(beforeMissingTokenCall);
  });

  it('treats close 403 as hostInvalid and close success as terminal with one API call', async () => {
    const api = createFakeApi();
    api.closeRoom.mockRejectedValueOnce(apiError('invalid_host_token', 403));
    api.closeRoom.mockResolvedValue(undefined);
    const pendingRefresh = deferred<RoomSnapshot>();
    api.getSnapshot.mockReturnValueOnce(pendingRefresh.promise);
    const initial = snapshotWith([textEntry('e_one', 1)]);
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, 'host-token'),
    );

    await act(async () => {
      const rejected = await result.current.closeRoom();
      expect(rejected.ok).toBe(false);
    });
    expect(result.current.state.hostInvalid).toBe(true);
    expect(result.current.state.unavailable).toBe(false);

    let refreshPromise!: Promise<void>;
    act(() => {
      refreshPromise = result.current.refresh();
    });
    expect(api.getSnapshot).toHaveBeenCalledTimes(1);

    await act(async () => {
      const closed = await result.current.closeRoom();
      expect(closed).toEqual({ ok: true, value: undefined });
    });
    expect(result.current.state.closed).toBe(true);
    expect(result.current.state.unavailable).toBe(true);
    expect(api.closeRoom).toHaveBeenCalledTimes(2);
    expect(api.closeRoom).toHaveBeenLastCalledWith('host-token');

    await act(async () => {
      pendingRefresh.resolve(snapshotWith([textEntry('e_stale', 2)]));
      await refreshPromise;
    });
    expect(result.current.state.closed).toBe(true);
    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_one',
    ]);

    const callsBefore = {
      getSnapshot: api.getSnapshot.mock.calls.length,
      sendText: api.sendText.mock.calls.length,
      uploadFile: api.uploadFile.mock.calls.length,
      deleteEntry: api.deleteEntry.mock.calls.length,
      closeRoom: api.closeRoom.mock.calls.length,
    };
    await act(async () => {
      await result.current.refresh();
      expect((await result.current.sendText('late', null)).ok).toBe(false);
      expect(
        (await result.current.uploadFile(new File(['x'], 'x.txt'), null)).ok,
      ).toBe(false);
      expect((await result.current.deleteEntry('e_one')).ok).toBe(false);
      expect((await result.current.closeRoom()).ok).toBe(false);
    });
    expect({
      getSnapshot: api.getSnapshot.mock.calls.length,
      sendText: api.sendText.mock.calls.length,
      uploadFile: api.uploadFile.mock.calls.length,
      deleteEntry: api.deleteEntry.mock.calls.length,
      closeRoom: api.closeRoom.mock.calls.length,
    }).toEqual(callsBefore);

    const noToken = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, null),
    );
    await act(async () => {
      const failed = await noToken.result.current.closeRoom();
      expect(failed.ok).toBe(false);
    });
    expect(api.closeRoom).toHaveBeenCalledTimes(callsBefore.closeRoom);
  });
});

describe('useRoomController download and refresh races', () => {
  it('returns download blobs and handles download failures by error code', async () => {
    const api = createFakeApi();
    const file = fileEntry('e_file', 2);
    const initial = snapshotWith([textEntry('e_one', 1), file]);
    const blob = new Blob(['file bytes']);
    api.downloadFile.mockResolvedValueOnce(blob);
    api.downloadFile.mockRejectedValueOnce(apiError('entry_not_found', 404));
    api.downloadFile.mockRejectedValueOnce(apiError('room_not_found', 404));
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, null),
    );

    await act(async () => {
      const ok = await result.current.downloadFile(file);
      expect(ok).toEqual({ ok: true, value: blob });
      const missing = await result.current.downloadFile(file);
      expect(missing.ok).toBe(false);
    });
    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_one',
    ]);

    await act(async () => {
      const roomGone = await result.current.downloadFile(file);
      expect(roomGone.ok).toBe(false);
    });
    expect(result.current.state.unavailable).toBe(true);
  });

  it('replays successful local sends and deletes over an older in-flight snapshot', async () => {
    const api = createFakeApi();
    const pending = deferred<RoomSnapshot>();
    api.getSnapshot.mockReturnValueOnce(pending.promise);
    api.sendText.mockResolvedValueOnce(textEntry('e_new', 3));
    api.deleteEntry.mockResolvedValueOnce(undefined);
    const initial = snapshotWith([
      textEntry('e_one', 1),
      textEntry('e_two', 2),
      textEntry('e_removed_by_other', 4),
    ]);
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, 'host-token'),
    );

    let refreshPromise!: Promise<void>;
    act(() => {
      refreshPromise = result.current.refresh();
    });
    await act(async () => {
      await result.current.sendText('new', null);
      await result.current.deleteEntry('e_one');
    });
    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_two',
      'e_new',
      'e_removed_by_other',
    ]);

    await act(async () => {
      // Snapshot was taken before the local send/delete and after the other member removed entry 4.
      pending.resolve(
        snapshotWith([
          textEntry('e_one', 1, 'stale one'),
          textEntry('e_two', 2, 'fresh two'),
        ]),
      );
      await refreshPromise;
    });

    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_two',
      'e_new',
    ]);
    expect((result.current.state.entries[0] as TextEntry).text).toBe(
      'fresh two',
    );
  });

  it('replays a committed upload over an older in-flight snapshot', async () => {
    const api = createFakeApi();
    const pending = deferred<RoomSnapshot>();
    api.getSnapshot.mockReturnValueOnce(pending.promise);
    const uploaded = fileEntry('e_uploaded', 2);
    api.uploadFile.mockResolvedValueOnce(uploaded);
    const initial = snapshotWith([textEntry('e_one', 1, 'old one')]);
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, 'host-token'),
    );

    let refreshPromise!: Promise<void>;
    act(() => {
      refreshPromise = result.current.refresh();
    });
    expect(result.current.state.refreshing).toBe(true);

    await act(async () => {
      const uploadResult = await result.current.uploadFile(
        new File(['pdf'], 'report.pdf'),
        null,
      );
      expect(uploadResult.ok).toBe(true);
      result.current.commitUploadedEntries([uploaded]);
    });
    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_one',
      'e_uploaded',
    ]);

    await act(async () => {
      pending.resolve(snapshotWith([textEntry('e_one', 1, 'fresh one')]));
      await refreshPromise;
    });

    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_one',
      'e_uploaded',
    ]);
    expect((result.current.state.entries[0] as TextEntry).text).toBe(
      'fresh one',
    );
  });

  it('keeps local sends when the in-flight refresh later fails', async () => {
    const api = createFakeApi();
    const pending = deferred<RoomSnapshot>();
    api.getSnapshot.mockReturnValueOnce(pending.promise);
    api.sendText.mockResolvedValueOnce(textEntry('e_new', 2));
    const initial = snapshotWith([textEntry('e_one', 1)]);
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, null),
    );

    let refreshPromise!: Promise<void>;
    act(() => {
      refreshPromise = result.current.refresh();
    });
    await act(async () => {
      await result.current.sendText('new', null);
    });

    const error = new RoomCrateError({ kind: 'network', message: 'offline' });
    await act(async () => {
      pending.reject(error);
      await refreshPromise;
    });

    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_one',
      'e_new',
    ]);
    expect(result.current.state.refreshError).toBe(error);
    expect(result.current.state.unavailable).toBe(false);
  });

  it('does not let a late in-flight snapshot revive a room_not_found room', async () => {
    const api = createFakeApi();
    const pending = deferred<RoomSnapshot>();
    api.getSnapshot.mockReturnValueOnce(pending.promise);
    api.sendText.mockRejectedValueOnce(apiError('room_not_found', 404));
    const initial = snapshotWith([textEntry('e_one', 1)]);
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, null),
    );

    let refreshPromise!: Promise<void>;
    act(() => {
      refreshPromise = result.current.refresh();
    });
    expect(result.current.state.refreshing).toBe(true);

    await act(async () => {
      const failed = await result.current.sendText('too late', null);
      expect(failed.ok).toBe(false);
    });
    expect(result.current.state.unavailable).toBe(true);
    expect(result.current.state.refreshing).toBe(false);

    await act(async () => {
      pending.resolve(snapshotWith([textEntry('e_stale', 2)]));
      await refreshPromise;
    });

    expect(result.current.state.unavailable).toBe(true);
    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_one',
    ]);
    expect(result.current.state.refreshing).toBe(false);
  });

  it('short-circuits all further room requests once room_not_found is terminal', async () => {
    const api = createFakeApi();
    const file = fileEntry('e_file', 2);
    const initial = snapshotWith([textEntry('e_one', 1), file]);
    api.getSnapshot.mockRejectedValueOnce(apiError('room_not_found', 404));
    const { result } = renderHook(() =>
      useRoomController(api, 'K7Q2M9', initial, 'host-token'),
    );

    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.state.unavailable).toBe(true);
    const callsAtTerminal = {
      getSnapshot: api.getSnapshot.mock.calls.length,
      sendText: api.sendText.mock.calls.length,
      uploadFile: api.uploadFile.mock.calls.length,
      deleteEntry: api.deleteEntry.mock.calls.length,
      downloadFile: api.downloadFile.mock.calls.length,
      closeRoom: api.closeRoom.mock.calls.length,
    };
    const outcomes: Array<{
      ok: true;
      value: unknown;
    } | {
      ok: false;
      error: RoomCrateError;
    }> = [];

    await act(async () => {
      await result.current.refresh();
      outcomes.push(await result.current.sendText('late', null));
      outcomes.push(
        await result.current.uploadFile(new File(['x'], 'x.txt'), null),
      );
      outcomes.push(await result.current.deleteEntry('e_one'));
      outcomes.push(await result.current.downloadFile(file));
      outcomes.push(await result.current.closeRoom());
      result.current.commitUploadedEntries([file]);
    });

    for (const outcome of outcomes) {
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) {
        expect(outcome.error.code).toBe('room_not_found');
      }
    }
    expect({
      getSnapshot: api.getSnapshot.mock.calls.length,
      sendText: api.sendText.mock.calls.length,
      uploadFile: api.uploadFile.mock.calls.length,
      deleteEntry: api.deleteEntry.mock.calls.length,
      downloadFile: api.downloadFile.mock.calls.length,
      closeRoom: api.closeRoom.mock.calls.length,
    }).toEqual(callsAtTerminal);
    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_one',
      'e_file',
    ]);
    expect(result.current.state.unavailable).toBe(true);
    expect(result.current.state.refreshing).toBe(false);
  });

  it('does not accept a late upload success after another request reports room_not_found', async () => {
    const api = createFakeApi();
    const pendingUpload = deferred<Entry>();
    const uploaded = fileEntry('e_late_file', 2);
    api.uploadFile.mockReturnValueOnce(pendingUpload.promise);
    api.getSnapshot.mockRejectedValueOnce(apiError('room_not_found', 404));
    const { result } = renderHook(() =>
      useRoomController(
        api,
        'K7Q2M9',
        snapshotWith([textEntry('e_one', 1)]),
        null,
      ),
    );

    let uploadPromise!: Promise<
      { ok: true; value: Entry } | { ok: false; error: RoomCrateError }
    >;
    act(() => {
      uploadPromise = result.current.uploadFile(
        new File(['late'], 'late.txt'),
        null,
      );
    });
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.state.unavailable).toBe(true);

    const outcome: {
      result: { ok: true; value: Entry } | { ok: false; error: RoomCrateError } | null;
    } = { result: null };
    await act(async () => {
      pendingUpload.resolve(uploaded);
      outcome.result = await uploadPromise;
    });

    expect(outcome.result?.ok).toBe(false);
    if (outcome.result !== null && !outcome.result.ok) {
      expect(outcome.result.error.code).toBe('room_not_found');
    }
    expect(result.current.state.entries.map((entry) => entry.id)).toEqual([
      'e_one',
    ]);
    expect(result.current.state.unavailable).toBe(true);
  });
});
