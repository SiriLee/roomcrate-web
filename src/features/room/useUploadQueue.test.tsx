import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { RoomCrateError } from '../../api/errors';
import type { Entry, TextEntry } from '../../domain/types';
import type { OperationResult } from './useRoomController';
import { useUploadQueue } from './useUploadQueue';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function file(name: string, body = name, type = 'text/plain'): File {
  return new File([body], name, { type });
}

function uploadedEntry(name: string, seq: number): TextEntry {
  return {
    id: `e_${name}`,
    seq,
    kind: 'text',
    createdAt: '2026-12-18T03:00:00Z',
    senderLabel: null,
    sourceIp: '192.168.1.10',
    text: name,
  };
}

function ok(entry: Entry): OperationResult<Entry> {
  return { ok: true, value: entry };
}

function apiError(
  code: string,
  status: number,
  message = `server-${code}`,
): RoomCrateError {
  return new RoomCrateError({
    kind: 'api',
    status,
    code,
    message,
  });
}

async function flushMicrotasks() {
  for (let index = 0; index < 4; index += 1) {
    await Promise.resolve();
  }
}

describe('useUploadQueue serial batches', () => {
  it('uploads A, B, C strictly in order, ignores addFiles while busy, captures one label, and commits once', async () => {
    const fileA = file('a.txt');
    const fileB = file('b.txt');
    const fileC = file('c.txt');
    const fileD = file('d.txt');
    const entryA = uploadedEntry('a.txt', 1);
    const entryB = uploadedEntry('b.txt', 2);
    const entryC = uploadedEntry('c.txt', 3);
    const pendingA = deferred<OperationResult<Entry>>();
    const pendingB = deferred<OperationResult<Entry>>();
    const pendingC = deferred<OperationResult<Entry>>();
    const pendingByFile = new Map<File, typeof pendingA>([
      [fileA, pendingA],
      [fileB, pendingB],
      [fileC, pendingC],
    ]);
    const uploadOne = vi.fn(
      (input: File) => pendingByFile.get(input)!.promise,
    );
    const commitEntries = vi.fn();
    const getSenderLabel = vi.fn<() => string | null>(() => 'Alice');
    const { result } = renderHook(() =>
      useUploadQueue({ uploadOne, commitEntries, getSenderLabel }),
    );

    let batch!: Promise<void>;
    act(() => {
      batch = result.current.addFiles([fileA, fileB, fileC]);
    });

    expect(result.current.busy).toBe(true);
    expect(getSenderLabel).toHaveBeenCalledTimes(1);
    expect(uploadOne).toHaveBeenCalledTimes(1);
    expect(uploadOne).toHaveBeenCalledWith(fileA, 'Alice');
    expect(result.current.items.map((item) => [item.file, item.status])).toEqual([
      [fileA, 'uploading'],
      [fileB, 'queued'],
      [fileC, 'queued'],
    ]);

    await act(async () => {
      await result.current.addFiles([fileD]);
    });
    expect(uploadOne).toHaveBeenCalledTimes(1);
    expect(result.current.items).toHaveLength(3);
    expect(commitEntries).not.toHaveBeenCalled();

    getSenderLabel.mockReturnValue('Changed during batch');
    await act(async () => {
      pendingA.resolve(ok(entryA));
      await flushMicrotasks();
    });
    expect(uploadOne).toHaveBeenCalledTimes(2);
    expect(uploadOne).toHaveBeenLastCalledWith(fileB, 'Alice');
    expect(commitEntries).not.toHaveBeenCalled();
    expect(result.current.items[0].status).toBe('done');

    await act(async () => {
      pendingB.resolve(ok(entryB));
      await flushMicrotasks();
    });
    expect(uploadOne).toHaveBeenCalledTimes(3);
    expect(uploadOne).toHaveBeenLastCalledWith(fileC, 'Alice');
    expect(commitEntries).not.toHaveBeenCalled();

    await act(async () => {
      pendingC.resolve(ok(entryC));
      await batch;
    });

    expect(commitEntries).toHaveBeenCalledTimes(1);
    expect(commitEntries).toHaveBeenCalledWith([entryA, entryB, entryC]);
    expect(result.current.items).toEqual([]);
    expect(result.current.busy).toBe(false);
    expect(getSenderLabel).toHaveBeenCalledTimes(1);
  });

  it('commits only successful items after a partial failure and retries only failed items on demand', async () => {
    const fileA = file('a.txt');
    const fileB = file('b.txt');
    const fileC = file('c.txt');
    const entryA = uploadedEntry('a.txt', 1);
    const entryB = uploadedEntry('b.txt', 2);
    const entryC = uploadedEntry('c.txt', 3);
    const pendingA = deferred<OperationResult<Entry>>();
    const pendingB = deferred<OperationResult<Entry>>();
    const pendingC = deferred<OperationResult<Entry>>();
    const pendingRetryB = deferred<OperationResult<Entry>>();
    const uploadOne = vi
      .fn()
      .mockReturnValueOnce(pendingA.promise)
      .mockReturnValueOnce(pendingB.promise)
      .mockReturnValueOnce(pendingC.promise)
      .mockReturnValueOnce(pendingRetryB.promise);
    const commitEntries = vi.fn();
    const getSenderLabel = vi
      .fn<() => string | null>()
      .mockReturnValue('Alice');
    const { result } = renderHook(() =>
      useUploadQueue({ uploadOne, commitEntries, getSenderLabel }),
    );
    const error = apiError('content_too_large', 413, 'file too large');

    let batch!: Promise<void>;
    act(() => {
      batch = result.current.addFiles([fileA, fileB, fileC]);
    });
    await act(async () => {
      pendingA.resolve(ok(entryA));
      await flushMicrotasks();
    });
    await act(async () => {
      pendingB.resolve({ ok: false, error });
      await flushMicrotasks();
    });
    await act(async () => {
      pendingC.resolve(ok(entryC));
      await batch;
    });

    expect(uploadOne).toHaveBeenCalledTimes(3);
    expect(commitEntries).toHaveBeenCalledTimes(1);
    expect(commitEntries).toHaveBeenCalledWith([entryA, entryC]);
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]).toMatchObject({
      file: fileB,
      status: 'failed',
      error,
    });
    expect(result.current.busy).toBe(false);
    expect(uploadOne).toHaveBeenCalledTimes(3);

    getSenderLabel.mockReturnValue('Bob');
    let retry!: Promise<void>;
    act(() => {
      retry = result.current.retryFailed();
    });
    expect(uploadOne).toHaveBeenCalledTimes(4);
    expect(uploadOne).toHaveBeenLastCalledWith(fileB, 'Bob');
    expect(commitEntries).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(true);

    await act(async () => {
      pendingRetryB.resolve(ok(entryB));
      await retry;
    });
    expect(commitEntries).toHaveBeenCalledTimes(2);
    expect(commitEntries).toHaveBeenLastCalledWith([entryB]);
    expect(result.current.items).toEqual([]);
    expect(result.current.busy).toBe(false);
  });

  it('retains every failed file and its error without automatic retries', async () => {
    const fileA = file('a.txt');
    const fileB = file('b.txt');
    const errorA = apiError('content_too_large', 413, 'too large');
    const errorB = apiError('storage_exceeded', 507, 'storage full');
    const uploadOne = vi.fn().mockResolvedValue({ ok: false, error: errorA });
    uploadOne
      .mockResolvedValueOnce({ ok: false, error: errorA })
      .mockResolvedValueOnce({ ok: false, error: errorB });
    const commitEntries = vi.fn();
    const { result } = renderHook(() =>
      useUploadQueue({
        uploadOne,
        commitEntries,
        getSenderLabel: () => null,
      }),
    );

    let batch!: Promise<void>;
    act(() => {
      batch = result.current.addFiles([fileA, fileB]);
    });
    await act(async () => {
      await batch;
    });

    expect(uploadOne).toHaveBeenCalledTimes(2);
    expect(commitEntries).not.toHaveBeenCalled();
    expect(result.current.items).toHaveLength(2);
    expect(result.current.items[0]).toMatchObject({
      file: fileA,
      status: 'failed',
      error: errorA,
    });
    expect(result.current.items[1]).toMatchObject({
      file: fileB,
      status: 'failed',
      error: errorB,
    });
    expect(result.current.busy).toBe(false);
    expect(uploadOne).toHaveBeenCalledTimes(2);
  });
});

describe('useUploadQueue room_not_found and edge cases', () => {
  it('stops after the first room_not_found, keeps queued files, and commits nothing', async () => {
    const fileA = file('a.txt');
    const fileB = file('b.txt');
    const fileC = file('c.txt');
    const roomGone = apiError('room_not_found', 404, 'gone');
    const uploadOne = vi.fn().mockResolvedValue({ ok: false, error: roomGone });
    const commitEntries = vi.fn();
    const { result } = renderHook(() =>
      useUploadQueue({
        uploadOne,
        commitEntries,
        getSenderLabel: () => 'Alice',
      }),
    );

    let batch!: Promise<void>;
    act(() => {
      batch = result.current.addFiles([fileA, fileB, fileC]);
    });
    await act(async () => {
      await batch;
    });

    expect(uploadOne).toHaveBeenCalledTimes(1);
    expect(commitEntries).not.toHaveBeenCalled();
    expect(result.current.items.map((item) => [item.file, item.status])).toEqual([
      [fileA, 'failed'],
      [fileB, 'queued'],
      [fileC, 'queued'],
    ]);
    expect(result.current.items[0].error).toBe(roomGone);
    expect(result.current.busy).toBe(false);

    await act(async () => {
      await result.current.retryFailed();
    });
    expect(uploadOne).toHaveBeenCalledTimes(1);
  });

  it('keeps a done file and failed/queued files without committing when room_not_found follows a success', async () => {
    const fileA = file('a.txt');
    const fileB = file('b.txt');
    const fileC = file('c.txt');
    const entryA = uploadedEntry('a.txt', 1);
    const roomGone = apiError('room_not_found', 404, 'gone');
    const uploadOne = vi.fn();
    uploadOne
      .mockResolvedValueOnce(ok(entryA))
      .mockResolvedValueOnce({ ok: false, error: roomGone });
    const commitEntries = vi.fn();
    const { result } = renderHook(() =>
      useUploadQueue({
        uploadOne,
        commitEntries,
        getSenderLabel: () => 'Alice',
      }),
    );

    let batch!: Promise<void>;
    act(() => {
      batch = result.current.addFiles([fileA, fileB, fileC]);
    });
    await act(async () => {
      await batch;
    });

    expect(uploadOne).toHaveBeenCalledTimes(2);
    expect(commitEntries).not.toHaveBeenCalled();
    expect(result.current.items.map((item) => [item.file, item.status])).toEqual([
      [fileA, 'done'],
      [fileB, 'failed'],
      [fileC, 'queued'],
    ]);
    expect(result.current.items[0].error).toBeNull();
    expect(result.current.busy).toBe(false);
  });

  it('queues zero-byte files and arbitrary MIME types unchanged', async () => {
    const empty = new File([], 'empty.bin');
    const unknown = new File(['payload'], 'unknown.weird', {
      type: 'application/x-unknown',
    });
    const entry = uploadedEntry('whatever', 1);
    const uploadOne = vi.fn().mockResolvedValue(ok(entry));
    const commitEntries = vi.fn();
    const { result } = renderHook(() =>
      useUploadQueue({
        uploadOne,
        commitEntries,
        getSenderLabel: () => null,
      }),
    );

    let batch!: Promise<void>;
    act(() => {
      batch = result.current.addFiles([empty, unknown]);
    });
    await act(async () => {
      await batch;
    });

    expect(uploadOne).toHaveBeenNthCalledWith(1, empty, null);
    expect(uploadOne).toHaveBeenNthCalledWith(2, unknown, null);
    expect(uploadOne.mock.calls[0][0].size).toBe(0);
    expect(uploadOne.mock.calls[1][0].type).toBe('application/x-unknown');
    expect(commitEntries).toHaveBeenCalledWith([entry, entry]);
  });

  it('swallows a late upload rejection after unmount without committing or throwing', async () => {
    const pending = deferred<OperationResult<Entry>>();
    const uploadOne = vi.fn().mockReturnValue(pending.promise);
    const commitEntries = vi.fn();
    const { result, unmount } = renderHook(() =>
      useUploadQueue({
        uploadOne,
        commitEntries,
        getSenderLabel: () => 'Alice',
      }),
    );

    let batch!: Promise<void>;
    act(() => {
      batch = result.current.addFiles([file('late.txt')]);
    });
    unmount();
    await act(async () => {
      pending.reject(new Error('late network failure'));
      await expect(batch).resolves.toBeUndefined();
    });
    expect(commitEntries).not.toHaveBeenCalled();
  });
});
