import { useState } from 'react';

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
}

interface SavedRoomFailure {
  inviteCode: string;
  error: RoomCrateError;
}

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
  const [entryBusy, setEntryBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdRoom, setCreatedRoom] = useState<CreatedRoom | null>(null);
  const [storageOk, setStorageOk] = useState(true);
  const [savedFailure, setSavedFailure] = useState<SavedRoomFailure | null>(
    null,
  );
  const [savedBusy, setSavedBusy] = useState<string | null>(null);

  function refreshSavedRooms() {
    setSavedRooms(storage.listRooms());
  }

  async function createRoom() {
    if (creating) {
      return;
    }
    setCreating(true);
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
      setCreating(false);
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
        },
        entries: [],
      },
      notice: storageOk ? null : LOCAL_SAVE_FAILED_NOTICE,
    });
  }

  async function enterByCode(event: React.FormEvent) {
    event.preventDefault();
    if (entryBusy) {
      return;
    }
    setEntryError(null);
    const normalized = normalizeInviteCode(entryCode);
    if (normalized === null) {
      setEntryError(ROOM_UNAVAILABLE_MESSAGE);
      return;
    }

    setEntryBusy(true);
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
      setEntryBusy(false);
    }
  }

  async function enterSavedRoom(room: SavedRoom) {
    if (savedBusy !== null) {
      return;
    }
    setSavedBusy(room.inviteCode);
    setSavedFailure(null);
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
      setSavedBusy(null);
    }
  }

  function removeSavedRecord(inviteCode: string) {
    if (!storage.removeRoom(inviteCode)) {
      setSavedFailure({
        inviteCode,
        error: new RoomCrateError({
          kind: 'invalid_response',
          message: '本机记录移除失败，请检查浏览器存储设置。',
        }),
      });
      return;
    }
    setSavedFailure(null);
    refreshSavedRooms();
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
    <section aria-label="房间入口">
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
          {savedRooms.length > 0 && (
            <section aria-label="本机保存的房间">
              <h2>本机保存的房间</h2>
              <ul>
                {savedRooms.map((room) => (
                  <li key={room.inviteCode}>
                    <span>{room.inviteCode}</span>
                    <button
                      type="button"
                      disabled={savedBusy !== null}
                      onClick={() => void enterSavedRoom(room)}
                    >
                      进入 {room.inviteCode}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {savedFailure !== null && (
            <div role="alert">
              <p>{errorMessage(savedFailure.error)}</p>
              {isRoomUnavailable(savedFailure.error) && (
                <button
                  type="button"
                  onClick={() => removeSavedRecord(savedFailure.inviteCode)}
                >
                  仅移除本机记录
                </button>
              )}
            </div>
          )}

          <section aria-label="创建房间">
            <button
              type="button"
              disabled={creating}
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
              value={entryCode}
              onChange={(event) => setEntryCode(event.target.value)}
            />
            <button type="submit" disabled={entryBusy}>
              进入房间
            </button>
          </form>
          {entryError !== null && <p role="alert">{entryError}</p>}

          <div>
            <label htmlFor="entry-sender-label">本机展示标识</label>
            <input
              id="entry-sender-label"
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
