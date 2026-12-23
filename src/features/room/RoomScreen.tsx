import { useContext, useRef, useState } from 'react';

import {
  errorMessage,
  isHostInvalid,
  isRoomUnavailable,
  type RoomCrateError,
} from '../../api/errors';
import { normalizeSenderLabel } from '../../domain/entries';
import { formatDateTime } from '../../domain/format';
import { formatHistory } from '../../domain/history';
import { AvatarContext } from '../../platform/appearance';
import { useT, type TranslationKey } from '../../i18n';
import { RoomSidebar } from './RoomSidebar';
import { Timeline } from './Timeline';
import type { Entry, RoomSnapshot } from '../../domain/types';
import type { AppServices } from '../../services';
import { EntryList } from './EntryList';
import { FileUploader } from './FileUploader';
import { HostControls } from './HostControls';
import { TextComposer } from './TextComposer';
import { useUploadQueue } from './useUploadQueue';
import {
  useRoomController,
  type OperationResult,
} from './useRoomController';

export interface RoomScreenProps {
  inviteCode: string;
  hostToken: string | null;
  initialSnapshot: RoomSnapshot;
  notice: TranslationKey | null;
  services: AppServices;
  onBack?(): void;
  onLeaveLocal(): void;
  onClosed(): void;
}

export function RoomScreen(props: RoomScreenProps) {
  const { inviteCode, hostToken, initialSnapshot, notice, services } = props;
  const { t, locale } = useT();
  const controller = useRoomController(
    services.api,
    inviteCode,
    initialSnapshot,
    hostToken,
  );
  const { state } = controller;
  const [copyStatus, setCopyStatus] = useState<TranslationKey | null>(null);
  const copyRequestRef = useRef(0);
  const [actionNotice, setActionNotice] = useState<RoomCrateError | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Entry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const avatar = useContext(AvatarContext);
  const [localAvatars, setLocalAvatars] = useState(() => new Map<string, string>());

  // Only successful sends in this room view establish local ownership.
  function rememberSent(entries: Entry[]) {
    setLocalAvatars(previous => {
      const next = new Map(previous);
      for (const entry of entries) next.set(entry.id, avatar);
      return next;
    });
  }

  const uploadQueue = useUploadQueue({
    uploadOne: (file, senderLabel) =>
      controller.uploadFile(file, senderLabel),
    commitEntries: (entries) => {
      rememberSent(entries);
      controller.commitUploadedEntries(entries);
    },
    getSenderLabel: () =>
      normalizeSenderLabel(services.storage.getSenderLabel()),
  });

  async function copyInviteCode() {
    const requestId = copyRequestRef.current + 1;
    copyRequestRef.current = requestId;
    const copied = await services.browser.copyText(inviteCode);
    if (requestId !== copyRequestRef.current) {
      return;
    }
    setCopyStatus(
      copied
        ? 'copy.inviteSuccess'
        : 'copy.inviteFailed',
    );
  }

  async function handleCloseRoom(): Promise<OperationResult> {
    const result = await controller.closeRoom();
    if (result.ok) {
      props.onClosed();
    }
    return result;
  }

  function requestDelete(entry: Entry) {
    if (deletingRef.current) {
      return;
    }
    setActionNotice(null);
    setPendingDelete(entry);
  }

  function cancelDelete() {
    if (deletingRef.current) {
      return;
    }
    setActionNotice(null);
    setPendingDelete(null);
  }

  async function confirmDelete() {
    if (pendingDelete === null || deletingRef.current) {
      return;
    }
    const target = pendingDelete;
    deletingRef.current = true;
    setDeleting(true);
    setActionNotice(null);
    try {
      const result = await controller.deleteEntry(target.id);
      if (result.ok) {
        setPendingDelete(null);
        setActionNotice(null);
      } else if (isHostInvalid(result.error)) {
        setPendingDelete(null);
      } else {
        setActionNotice(result.error);
        if (
          result.error.code === 'entry_not_found' ||
          isRoomUnavailable(result.error)
        ) {
          setPendingDelete(null);
        }
      }
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  }

  const roomError = state.unavailable
    ? t('errors.roomUnavailable')
    : state.refreshError !== null
      ? errorMessage(state.refreshError, t)
      : null;
  const actionsDisabled = state.unavailable || state.closed;
  const canManage =
    Boolean(hostToken) &&
    !state.hostInvalid &&
    !state.unavailable &&
    !state.closed;

  return (
    <section className="room" aria-label={t('room.sectionAria')}>
      <RoomSidebar>
        {props.onBack && (
          <button disabled={uploadQueue.busy || deleting} onClick={props.onBack}>
            {t('room.home')}
          </button>
        )}
        <div className="room-details">
          <small>{t('common.inviteCode')}</small>
          <code>{inviteCode}</code>
          <small>{t('room.expires', { time: formatDateTime(initialSnapshot.room.expiresAt, locale) })}</small>
          <button onClick={() => void copyInviteCode()}>{t('common.copyInviteCode')}</button>
          {copyStatus !== null && <p role="status">{t(copyStatus)}</p>}
        </div>
        <div className="room-tools">
          <small>{t('room.tools')}</small>
          <button disabled={!state.entries.length} onClick={() =>
            services.browser.downloadBlob(
              new Blob([formatHistory(state.entries)], { type: 'application/json' }),
              'roomcrate-' + new Date().toISOString().slice(0, 10) + '.json',
            )
          }>{t('room.exportHistory')}</button>
        </div>
        <div className="room-exit">
          <button onClick={props.onLeaveLocal}>{t('room.leave')}</button>
          {canManage && (
            <HostControls disabled={deleting} onClose={handleCloseRoom} />
          )}
        </div>
      </RoomSidebar>
      <div className="conversation">
        <header>
          <h2>{t('room.conversationTitle')}</h2>
          <span className="role">{canManage ? t('common.owner') : t('common.member')}</span>
          <button
            disabled={state.refreshing || state.unavailable}
            onClick={() => void controller.refresh()}
          >
            {t('room.refresh')}
          </button>
        </header>
        {notice !== null && <p role="status">{t(notice)}</p>}
        {roomError !== null && <p role="alert">{roomError}</p>}
        {actionNotice !== null && !state.unavailable && (
          <p role="alert">{errorMessage(actionNotice, t)}</p>
        )}
        {state.hostInvalid && (
          <p role="alert">{t('room.hostInvalid')}</p>
        )}

        {canManage && pendingDelete !== null && (
          <section role="alertdialog" aria-label={t('room.deleteDialogAria')}>
            <p>{t('room.deleteConfirm')}</p>
            {deleting && <p role="status">{t('room.deleting')}</p>}
            <button
              type="button"
              disabled={deleting}
              onClick={() => void confirmDelete()}
            >
              {t('room.confirmDelete')}
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={cancelDelete}
            >
              {t('room.cancelDelete')}
            </button>
          </section>
        )}

        <Timeline>
          {!state.entries.length && <p className="empty">{t('room.empty')}</p>}
          <EntryList
            entries={state.entries}
            localAvatars={localAvatars}
            inviteCode={inviteCode}
            config={services.config}
            canManage={canManage}
            onDelete={requestDelete}
            disabled={actionsDisabled}
            onDownload={(entry) => {
              setActionNotice(null);
              return controller.downloadFile(entry);
            }}
            onNotice={setActionNotice}
            browser={services.browser}
          />
        </Timeline>
        <div className="composer">
          <FileUploader
            disabled={actionsDisabled}
            queue={uploadQueue}
          />
          <TextComposer
            disabled={actionsDisabled}
            onPasteFiles={(files) => {
              if (actionsDisabled || uploadQueue.busy) {
                return;
              }
              void uploadQueue.addFiles(files);
            }}
            onSend={async (text) => {
              const result = await controller.sendText(
                text,
                normalizeSenderLabel(services.storage.getSenderLabel()),
              );
              if (result.ok) rememberSent([result.value]);
              return result;
            }}
          />
        </div>
      </div>
    </section>
  );
}
