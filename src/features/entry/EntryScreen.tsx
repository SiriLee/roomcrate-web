import { useRef, useState } from 'react';

import {
  errorMessage,
  isRoomUnavailable,
  RoomCrateError,
} from '../../api/errors';
import { normalizeInviteCode } from '../../domain/invite-code';
import type { CreatedRoom, RoomSnapshot } from '../../domain/types';
import type {
  SavedRoom,
} from '../../platform/room-storage';
import type { AppServices } from '../../services';
import { CreatedRoomPanel } from './CreatedRoomPanel';

const ROOM_UNAVAILABLE_MESSAGE = '房间不存在或已关闭，请确认邀请码';
const LOCAL_SAVE_FAILED_NOTICE =
  '本机保存失败，请立即自行备份邀请码和管理 token。';

export interface OpenedRoom {
  inviteCode: string;
  hostToken: string | null;
  snapshot: RoomSnapshot;
  notice: string | null;
}

export interface EntryScreenProps {
  services: Pick<AppServices, 'api' | 'storage' | 'browser'>;
  notice: string | null;
  onOpenRoom(open: OpenedRoom): void;
  onDismissNotice?(): void;
}

interface SavedRoomFailure {
  inviteCode: string;
  error: RoomCrateError;
}

type EntryOperation = 'create' | 'code' | `saved:${string}`;

function asRoomCrateError(error: unknown): RoomCrateError {
  if (error instanceof RoomCrateError) {
    return error;
  }
  return new RoomCrateError({
    kind: 'invalid_response',
    message: error instanceof Error ? error.message : 'Unexpected error',
  });
}

export function EntryScreen({
  services,
  notice,
  onOpenRoom,
  onDismissNotice,
}: EntryScreenProps) {
  const { api, storage, browser } = services;
  const [savedRooms, setSavedRooms] = useState<SavedRoom[]>(() =>
    storage.listRooms(),
  );
  const [senderLabel, setSenderLabel] = useState(() =>
    storage.getSenderLabel(),
  );
  const [labelError, setLabelError] = useState<string | null>(null);
  const [entryCode, setEntryCode] = useState('');
  const [entryError, setEntryError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdRoom, setCreatedRoom] = useState<CreatedRoom | null>(null);
  const [storageOk, setStorageOk] = useState(true);
  const [savedFailure, setSavedFailure] = useState<SavedRoomFailure | null>(
    null,
  );
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [busyOperation, setBusyOperation] = useState<EntryOperation | null>(
    null,
  );
  const operationRef = useRef<EntryOperation | null>(null);
  const entryBlocked = busyOperation !== null;

  function beginOperation(operation: EntryOperation): boolean {
    if (operationRef.current !== null) {
      return false;
    }
    operationRef.current = operation;
    setBusyOperation(operation);
    return true;
  }

  function finishOperation(operation: EntryOperation): void {
    if (operationRef.current === operation) {
      operationRef.current = null;
      setBusyOperation(null);
    }
  }

  function refreshSavedRooms() {
    setSavedRooms(storage.listRooms());
  }

  async function createRoom() {
    if (!beginOperation('create')) {
      return;
    }
    setCreateError(null);
    try {
      const room = await api.createRoom();
      const saved = storage.saveRoom({
        inviteCode: room.inviteCode,
        hostToken: room.hostToken,
      });
      setStorageOk(saved);
      setCreatedRoom(room);
      refreshSavedRooms();
    } catch (error) {
      setCreateError(errorMessage(asRoomCrateError(error)));
    } finally {
      finishOperation('create');
    }
  }

  function enterCreatedRoom() {
    if (createdRoom === null) {
      return;
    }
    onOpenRoom({
      inviteCode: createdRoom.inviteCode,
      hostToken: createdRoom.hostToken,
      snapshot: {
        room: {
          createdAt: createdRoom.createdAt,
          expiresAt: createdRoom.expiresAt,
          ...(createdRoom.senderProfiles && { senderProfiles: true }),
        },
        entries: [],
      },
      notice: storageOk ? null : LOCAL_SAVE_FAILED_NOTICE,
    });
  }

  async function enterByCode(event: React.FormEvent) {
    event.preventDefault();
    if (operationRef.current !== null) {
      return;
    }
    setEntryError(null);
    const normalized = normalizeInviteCode(entryCode);
    if (normalized === null) {
      setEntryError(ROOM_UNAVAILABLE_MESSAGE);
      return;
    }

    if (!beginOperation('code')) {
      return;
    }
    try {
      const snapshot = await api.getSnapshot(normalized);
      const existing = storage.findByCode(normalized);
      const hostToken = existing?.hostToken ?? null;
      const saved = storage.saveRoom({
        inviteCode: normalized,
        hostToken,
      });
      onOpenRoom({
        inviteCode: normalized,
        hostToken,
        snapshot,
        notice: saved ? null : LOCAL_SAVE_FAILED_NOTICE,
      });
    } catch (error) {
      setEntryError(errorMessage(asRoomCrateError(error)));
    } finally {
      finishOperation('code');
    }
  }

  async function enterSavedRoom(room: SavedRoom) {
    const operation: EntryOperation = `saved:${room.inviteCode}`;
    if (!beginOperation(operation)) {
      return;
    }
    setSavedFailure(null);
    setRemoveError(null);
    try {
      const snapshot = await api.getSnapshot(room.inviteCode);
      onOpenRoom({
        inviteCode: room.inviteCode,
        hostToken: room.hostToken,
        snapshot,
        notice: null,
      });
    } catch (error) {
      setSavedFailure({
        inviteCode: room.inviteCode,
        error: asRoomCrateError(error),
      });
    } finally {
      finishOperation(operation);
    }
  }

  function removeSavedRecord(inviteCode: string) {
    if (!storage.removeRoom(inviteCode)) {
      setRemoveError('本机记录移除失败，请检查浏览器存储设置。');
      return;
    }
    setRemoveError(null);
    setSavedFailure((current) =>
      current?.inviteCode === inviteCode ? null : current,
    );
    refreshSavedRooms();
    onDismissNotice?.();
  }

  function changeSenderLabel(next: string) {
    setSenderLabel(next);
    if (storage.setSenderLabel(next)) {
      setLabelError(null);
    } else {
      setLabelError('展示标识保存失败，本次发送仍使用上次保存的值。');
    }
  }

  return (
    <section aria-label="房间入口" className="home">
      {notice !== null && <p role="status">{notice}</p>}

      {createdRoom !== null ? (
        <CreatedRoomPanel
          room={createdRoom}
          storageOk={storageOk}
          browser={browser}
          onEnter={enterCreatedRoom}
        />
      ) : (
        <>
          <header>
            <h1>临时分享空间</h1>
            <p>分享文字和文件，最长保留 24 小时。</p>
          </header>
          {savedRooms.length > 0 && (
            <section className="saved" aria-label="本机保存的房间">
              <h2>本机保存的房间</h2>
              <ul>
                {savedRooms.map((room) => (
                  <li key={room.inviteCode}>
                    <span>{room.hostToken ? '房主' : '成员'}</span>
                    <button
                      type="button"
                      disabled={entryBlocked}
                      onClick={() => void enterSavedRoom(room)}
                    >
                      进入 {room.inviteCode}
                    </button>
                    <button
                      type="button"
                      aria-label={`移除 ${room.inviteCode} 的本机记录`}
                      disabled={entryBlocked}
                      onClick={() => removeSavedRecord(room.inviteCode)}
                    >
                      移除本机记录
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {removeError !== null && savedFailure === null && (
            <p role="alert">{removeError}</p>
          )}

          {savedFailure !== null && (
            <div role="alert">
              <p>{errorMessage(savedFailure.error)}</p>
              {removeError !== null && <p>{removeError}</p>}
              {isRoomUnavailable(savedFailure.error) && (
                <button
                  type="button"
                  disabled={entryBlocked}
                  onClick={() => removeSavedRecord(savedFailure.inviteCode)}
                >
                  仅移除本机记录
                </button>
              )}
            </div>
          )}

          <section className="create" aria-label="创建房间">
            <button
              type="button"
              disabled={entryBlocked}
              onClick={() => void createRoom()}
            >
              创建房间
            </button>
            {createError !== null && <p role="alert">{createError}</p>}
          </section>

          <form onSubmit={(event) => void enterByCode(event)}>
            <label htmlFor="entry-invite-code">邀请码</label>
            <input
              id="entry-invite-code"
              placeholder="输入 6 位邀请码"
              autoComplete="off"
              spellCheck={false}
              value={entryCode}
              disabled={entryBlocked}
              onChange={(event) => setEntryCode(event.target.value)}
            />
            <button type="submit" disabled={entryBlocked}>
              进入房间
            </button>
          </form>
          {entryError !== null && <p role="alert">{entryError}</p>}

          <div className="identity">
            <label htmlFor="entry-sender-label">本机展示标识</label>
            <input
              id="entry-sender-label"
              placeholder="可选，例如小林的电脑"
              value={senderLabel}
              onChange={(event) => changeSenderLabel(event.target.value)}
            />
            {labelError !== null && <p role="alert">{labelError}</p>}
          </div>
        </>
      )}
    </section>
  );
}
