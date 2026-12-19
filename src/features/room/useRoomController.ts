import { useReducer, useRef } from 'react';

import {
  isHostInvalid,
  isRoomUnavailable,
  RoomCrateError,
} from '../../api/errors';
import type { RoomApi } from '../../api/room-api';
import type { LocalMutation } from '../../domain/entries';
import type {
  Entry,
  FileEntry,
  RoomSnapshot,
} from '../../domain/types';
import {
  initialRoomState,
  roomReducer,
  type RoomState,
} from './room-state';

export type OperationResult<T = void> =
  | { ok: true; value: T }
  | { ok: false; error: RoomCrateError };

export interface RoomController {
  state: RoomState;
  refresh(): Promise<void>;
  sendText(
    text: string,
    senderLabel: string | null,
  ): Promise<OperationResult<Entry>>;
  uploadFile(
    file: File,
    senderLabel: string | null,
  ): Promise<OperationResult<Entry>>;
  commitUploadedEntries(entries: Entry[]): void;
  deleteEntry(entryId: string): Promise<OperationResult>;
  downloadFile(entry: FileEntry): Promise<OperationResult<Blob>>;
  closeRoom(): Promise<OperationResult>;
}

function asRoomCrateError(error: unknown): RoomCrateError {
  if (error instanceof RoomCrateError) {
    return error;
  }
  return new RoomCrateError({
    kind: 'invalid_response',
    message: error instanceof Error ? error.message : 'Unexpected client error',
  });
}

function invalidHostTokenError(): RoomCrateError {
  return new RoomCrateError({
    kind: 'api',
    status: 403,
    code: 'invalid_host_token',
    message: '管理令牌无效',
  });
}

function roomClosedError(): RoomCrateError {
  return new RoomCrateError({
    kind: 'api',
    status: null,
    code: 'room_not_found',
    message: '房间已关闭',
  });
}

function failure<T>(error: RoomCrateError): OperationResult<T> {
  return { ok: false, error };
}

export function useRoomController(
  api: RoomApi,
  inviteCode: string,
  initialSnapshot: RoomSnapshot,
  hostToken: string | null,
): RoomController {
  const [state, dispatch] = useReducer(
    roomReducer,
    initialSnapshot,
    initialRoomState,
  );
  const closedRef = useRef(false);
  const refreshInFlightRef = useRef(false);
  const replayLogRef = useRef<LocalMutation[] | null>(null);

  function recordMutation(mutation: LocalMutation): void {
    if (closedRef.current) {
      return;
    }
    replayLogRef.current?.push(mutation);
    dispatch({ type: 'local-mutation', mutation });
  }

  function handleError(
    error: unknown,
    allowHostInvalid: boolean,
  ): RoomCrateError {
    const normalized = asRoomCrateError(error);
    if (closedRef.current) {
      return normalized;
    }
    if (allowHostInvalid && isHostInvalid(normalized)) {
      dispatch({ type: 'host-invalid' });
    }
    if (isRoomUnavailable(normalized)) {
      dispatch({ type: 'room-unavailable', error: normalized });
    }
    return normalized;
  }

  async function refresh(): Promise<void> {
    if (closedRef.current || refreshInFlightRef.current) {
      return;
    }
    refreshInFlightRef.current = true;
    replayLogRef.current = [];
    dispatch({ type: 'refresh-started' });
    try {
      const snapshot = await api.getSnapshot(inviteCode);
      if (closedRef.current) {
        return;
      }
      dispatch({
        type: 'snapshot-replaced',
        snapshot,
        replay: replayLogRef.current ?? [],
      });
    } catch (error) {
      if (!closedRef.current) {
        dispatch({
          type: 'refresh-failed',
          error: asRoomCrateError(error),
        });
      }
    } finally {
      refreshInFlightRef.current = false;
      replayLogRef.current = null;
    }
  }

  async function sendText(
    text: string,
    senderLabel: string | null,
  ): Promise<OperationResult<Entry>> {
    if (closedRef.current) {
      return failure(roomClosedError());
    }
    try {
      const entry = await api.sendText(inviteCode, text, senderLabel);
      if (closedRef.current) {
        return failure(roomClosedError());
      }
      recordMutation({ kind: 'upsert-entry', entry });
      return { ok: true, value: entry };
    } catch (error) {
      return failure(handleError(error, false));
    }
  }

  async function uploadFile(
    file: File,
    senderLabel: string | null,
  ): Promise<OperationResult<Entry>> {
    if (closedRef.current) {
      return failure(roomClosedError());
    }
    try {
      const entry = await api.uploadFile(inviteCode, file, senderLabel);
      if (closedRef.current) {
        return failure(roomClosedError());
      }
      return { ok: true, value: entry };
    } catch (error) {
      return failure(handleError(error, false));
    }
  }

  function commitUploadedEntries(entries: Entry[]): void {
    for (const entry of entries) {
      recordMutation({ kind: 'upsert-entry', entry });
    }
  }

  async function deleteEntry(entryId: string): Promise<OperationResult> {
    if (closedRef.current) {
      return failure(roomClosedError());
    }
    if (hostToken === null) {
      return failure(invalidHostTokenError());
    }
    try {
      await api.deleteEntry(hostToken, entryId);
      if (closedRef.current) {
        return failure(roomClosedError());
      }
      recordMutation({ kind: 'remove-entry', entryId });
      return { ok: true, value: undefined };
    } catch (error) {
      const normalized = handleError(error, true);
      if (!closedRef.current && normalized.code === 'entry_not_found') {
        recordMutation({ kind: 'remove-entry', entryId });
      }
      return failure(normalized);
    }
  }

  async function downloadFile(
    entry: FileEntry,
  ): Promise<OperationResult<Blob>> {
    if (closedRef.current) {
      return failure(roomClosedError());
    }
    try {
      const blob = await api.downloadFile(inviteCode, entry.file);
      if (closedRef.current) {
        return failure(roomClosedError());
      }
      return { ok: true, value: blob };
    } catch (error) {
      const normalized = handleError(error, false);
      if (!closedRef.current && normalized.code === 'entry_not_found') {
        recordMutation({ kind: 'remove-entry', entryId: entry.id });
      }
      return failure(normalized);
    }
  }

  async function closeRoom(): Promise<OperationResult> {
    if (closedRef.current) {
      return failure(roomClosedError());
    }
    if (hostToken === null) {
      return failure(invalidHostTokenError());
    }
    try {
      await api.closeRoom(hostToken);
      closedRef.current = true;
      replayLogRef.current = null;
      dispatch({ type: 'room-closed' });
      return { ok: true, value: undefined };
    } catch (error) {
      return failure(handleError(error, true));
    }
  }

  return {
    state,
    refresh,
    sendText,
    uploadFile,
    commitUploadedEntries,
    deleteEntry,
    downloadFile,
    closeRoom,
  };
}
