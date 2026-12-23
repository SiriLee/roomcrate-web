import { useRef, useState } from 'react';

import {
  errorMessage,
  isRoomUnavailable,
  RoomCrateError,
} from '../../api/errors';
import { normalizeInviteCode } from '../../domain/invite-code';
import type { CreatedRoom, RoomSnapshot } from '../../domain/types';
import { useT, type TranslationKey } from '../../i18n';
import type {
  SavedRoom,
} from '../../platform/room-storage';
import type { AppServices } from '../../services';
import { CreatedRoomPanel } from './CreatedRoomPanel';

export interface OpenedRoom {
  inviteCode: string;
  hostToken: string | null;
  snapshot: RoomSnapshot;
  notice: TranslationKey | null;
}

export interface EntryScreenProps {
  services: Pick<AppServices, 'api' | 'storage' | 'browser'>;
  notice: TranslationKey | null;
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
  const { t } = useT();
  const [savedRooms, setSavedRooms] = useState<SavedRoom[]>(() =>
    storage.listRooms(),
  );
  const [senderLabel, setSenderLabel] = useState(() =>
    storage.getSenderLabel(),
  );
  const [labelError, setLabelError] = useState<TranslationKey | null>(null);
  const [entryCode, setEntryCode] = useState('');
  const [entryError, setEntryError] = useState<
    RoomCrateError | TranslationKey | null
  >(null);
  const [createError, setCreateError] = useState<RoomCrateError | null>(null);
  const [createdRoom, setCreatedRoom] = useState<CreatedRoom | null>(null);
  const [storageOk, setStorageOk] = useState(true);
  const [savedFailure, setSavedFailure] = useState<SavedRoomFailure | null>(
    null,
  );
  const [removeError, setRemoveError] = useState<TranslationKey | null>(null);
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
      setCreateError(asRoomCrateError(error));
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
        },
        entries: [],
      },
      notice: storageOk ? null : 'entry.localSaveFailed',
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
      setEntryError('errors.roomUnavailable');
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
        notice: saved ? null : 'entry.localSaveFailed',
      });
    } catch (error) {
      setEntryError(asRoomCrateError(error));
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
      setRemoveError('entry.removeFailed');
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
      setLabelError('entry.senderLabelSaveFailed');
    }
  }

  return (
    <section aria-label={t('entry.sectionAria')} className="home">
      {notice !== null && <p role="status">{t(notice)}</p>}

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
            <h1>{t('entry.title')}</h1>
            <p>{t('entry.subtitle')}</p>
          </header>
          {savedRooms.length > 0 && (
            <section className="saved" aria-label={t('entry.savedSectionAria')}>
              <h2>{t('entry.savedTitle')}</h2>
              <ul>
                {savedRooms.map((room) => (
                  <li key={room.inviteCode}>
                    <span>{room.hostToken ? t('common.owner') : t('common.member')}</span>
                    <button
                      type="button"
                      disabled={entryBlocked}
                      onClick={() => void enterSavedRoom(room)}
                    >
                      {t('entry.savedEnter', { code: room.inviteCode })}
                    </button>
                    <button
                      type="button"
                      aria-label={t('entry.savedRemoveAria', { code: room.inviteCode })}
                      disabled={entryBlocked}
                      onClick={() => removeSavedRecord(room.inviteCode)}
                    >
                      {t('entry.removeSaved')}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {removeError !== null && savedFailure === null && (
            <p role="alert">{t(removeError)}</p>
          )}

          {savedFailure !== null && (
            <div role="alert">
              <p>{errorMessage(savedFailure.error, t)}</p>
              {removeError !== null && <p>{t(removeError)}</p>}
              {isRoomUnavailable(savedFailure.error) && (
                <button
                  type="button"
                  disabled={entryBlocked}
                  onClick={() => removeSavedRecord(savedFailure.inviteCode)}
                >
                  {t('entry.removeOnly')}
                </button>
              )}
            </div>
          )}

          <section className="create" aria-label={t('entry.create')}>
            <button
              type="button"
              disabled={entryBlocked}
              onClick={() => void createRoom()}
            >
              {t('entry.create')}
            </button>
            {createError !== null && (
              <p role="alert">{errorMessage(createError, t)}</p>
            )}
          </section>

          <form onSubmit={(event) => void enterByCode(event)}>
            <label htmlFor="entry-invite-code">{t('entry.inviteCode')}</label>
            <input
              id="entry-invite-code"
              placeholder={t('entry.inviteCodePlaceholder')}
              autoComplete="off"
              spellCheck={false}
              value={entryCode}
              disabled={entryBlocked}
              onChange={(event) => setEntryCode(event.target.value)}
            />
            <button type="submit" disabled={entryBlocked}>
              {t('entry.enter')}
            </button>
          </form>
          {entryError !== null && (
            <p role="alert">
              {typeof entryError === 'string' ? t(entryError) : errorMessage(entryError, t)}
            </p>
          )}

          <div className="identity">
            <label htmlFor="entry-sender-label">{t('entry.senderLabel')}</label>
            <input
              id="entry-sender-label"
              placeholder={t('entry.senderLabelPlaceholder')}
              value={senderLabel}
              onChange={(event) => changeSenderLabel(event.target.value)}
            />
            {labelError !== null && <p role="alert">{t(labelError)}</p>}
          </div>
        </>
      )}
    </section>
  );
}
