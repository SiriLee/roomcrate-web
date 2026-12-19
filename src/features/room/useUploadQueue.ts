import { useEffect, useRef, useState } from 'react';

import { isRoomUnavailable, RoomCrateError } from '../../api/errors';
import type { Entry } from '../../domain/types';
import type { OperationResult } from './useRoomController';

export type UploadStatus = 'queued' | 'uploading' | 'done' | 'failed';

export interface UploadItem {
  id: string;
  file: File;
  status: UploadStatus;
  error: RoomCrateError | null;
}

export interface UseUploadQueueOptions {
  uploadOne(
    file: File,
    senderLabel: string | null,
  ): Promise<OperationResult<Entry>>;
  commitEntries(entries: Entry[]): void;
  getSenderLabel(): string | null;
}

export interface UploadQueueController {
  items: UploadItem[];
  busy: boolean;
  addFiles(files: File[]): Promise<void>;
  retryFailed(): Promise<void>;
}

function asRoomCrateError(error: unknown): RoomCrateError {
  if (error instanceof RoomCrateError) {
    return error;
  }
  return new RoomCrateError({
    kind: 'invalid_response',
    message: error instanceof Error ? error.message : 'Unexpected upload error',
  });
}

export function useUploadQueue(
  options: UseUploadQueueOptions,
): UploadQueueController {
  const { uploadOne, commitEntries, getSenderLabel } = options;
  const [items, setItems] = useState<UploadItem[]>([]);
  const [busy, setBusy] = useState(false);
  const itemsRef = useRef<UploadItem[]>([]);
  const busyRef = useRef(false);
  const terminalRef = useRef(false);
  const mountedRef = useRef(true);
  const nextIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function updateItems(
    updater: (current: UploadItem[]) => UploadItem[],
  ): void {
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    if (mountedRef.current) {
      setItems(next);
    }
  }

  async function runBatch(targetIds: string[]): Promise<void> {
    busyRef.current = true;
    if (mountedRef.current) {
      setBusy(true);
    }
    const senderLabel = getSenderLabel();
    const successes: Entry[] = [];
    const successIds = new Set<string>();
    let terminal = false;

    try {
      for (const id of targetIds) {
        const target = itemsRef.current.find((item) => item.id === id);
        if (target === undefined) {
          continue;
        }
        updateItems((current) =>
          current.map((item) =>
            item.id === id
              ? { ...item, status: 'uploading', error: null }
              : item,
          ),
        );

        let result: OperationResult<Entry>;
        try {
          result = await uploadOne(target.file, senderLabel);
        } catch (error) {
          result = { ok: false, error: asRoomCrateError(error) };
        }
        if (!mountedRef.current) {
          return;
        }

        if (result.ok) {
          successes.push(result.value);
          successIds.add(id);
          updateItems((current) =>
            current.map((item) =>
              item.id === id
                ? { ...item, status: 'done', error: null }
                : item,
            ),
          );
        } else {
          updateItems((current) =>
            current.map((item) =>
              item.id === id
                ? { ...item, status: 'failed', error: result.error }
                : item,
            ),
          );
          if (isRoomUnavailable(result.error)) {
            terminal = true;
            break;
          }
        }
      }

      if (!mountedRef.current) {
        return;
      }
      if (terminal) {
        terminalRef.current = true;
        return;
      }

      if (successes.length > 0) {
        commitEntries(successes);
      }
      updateItems((current) =>
        current.filter((item) => !successIds.has(item.id)),
      );
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  }

  async function addFiles(files: File[]): Promise<void> {
    if (
      busyRef.current ||
      terminalRef.current ||
      files.length === 0
    ) {
      return;
    }

    const newItems: UploadItem[] = files.map((file) => {
      nextIdRef.current += 1;
      return {
        id: `upload-${nextIdRef.current}`,
        file,
        status: 'queued',
        error: null,
      };
    });
    updateItems((current) => [...current, ...newItems]);
    await runBatch(newItems.map((item) => item.id));
  }

  async function retryFailed(): Promise<void> {
    if (busyRef.current || terminalRef.current) {
      return;
    }
    const targetIds = itemsRef.current
      .filter((item) => item.status === 'failed')
      .map((item) => item.id);
    if (targetIds.length === 0) {
      return;
    }
    await runBatch(targetIds);
  }

  return { items, busy, addFiles, retryFailed };
}
