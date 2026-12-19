import { useState } from 'react';

import { errorMessage } from '../../api/errors';
import { normalizeSenderLabel } from '../../domain/entries';
import type { RoomSnapshot } from '../../domain/types';
import type { AppServices } from '../../services';
import { EntryList } from './EntryList';
import { FileUploader } from './FileUploader';
import { TextComposer } from './TextComposer';
import { useUploadQueue } from './useUploadQueue';
import { useRoomController } from './useRoomController';

const ROOM_UNAVAILABLE_MESSAGE = '房间不存在或已关闭，请确认邀请码';

export interface RoomScreenProps {
  inviteCode: string;
  hostToken: string | null;
  initialSnapshot: RoomSnapshot;
  notice: string | null;
  services: AppServices;
  onLeaveLocal(): void;
  onClosed(): void;
}

export function RoomScreen(props: RoomScreenProps) {
  const { inviteCode, hostToken, initialSnapshot, notice, services } = props;
  const controller = useRoomController(
    services.api,
    inviteCode,
    initialSnapshot,
    hostToken,
  );
  const { state } = controller;
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const uploadQueue = useUploadQueue({
    uploadOne: (file, senderLabel) =>
      controller.uploadFile(file, senderLabel),
    commitEntries: (entries) => controller.commitUploadedEntries(entries),
    getSenderLabel: () =>
      normalizeSenderLabel(services.storage.getSenderLabel()),
  });

  async function copyInviteCode() {
    const copied = await services.browser.copyText(inviteCode);
    setCopyStatus(
      copied
        ? '已复制邀请码'
        : '复制失败，请手动选择邀请码复制。',
    );
  }

  const roomError = state.unavailable
    ? ROOM_UNAVAILABLE_MESSAGE
    : state.refreshError !== null
      ? errorMessage(state.refreshError)
      : null;
  const actionsDisabled = state.unavailable || state.closed;

  return (
    <section aria-label="房间">
      {notice !== null && <p role="status">{notice}</p>}
      <header>
        <code>{inviteCode}</code>
        <button
          type="button"
          onClick={() => void copyInviteCode()}
        >
          复制邀请码
        </button>
        <button
          type="button"
          disabled={state.refreshing || state.unavailable}
          onClick={() => void controller.refresh()}
        >
          刷新
        </button>
        <button type="button" onClick={props.onLeaveLocal}>
          离开并忘记房间
        </button>
      </header>

      {copyStatus !== null && <p role="status">{copyStatus}</p>}
      {roomError !== null && <p role="alert">{roomError}</p>}
      {actionNotice !== null && !state.unavailable && (
        <p role="alert">{actionNotice}</p>
      )}

      <EntryList
        entries={state.entries}
        inviteCode={inviteCode}
        config={services.config}
        canManage={hostToken !== null}
        disabled={actionsDisabled}
        onDownload={(entry) => {
          setActionNotice(null);
          return controller.downloadFile(entry);
        }}
        onNotice={setActionNotice}
        browser={services.browser}
      />
      <FileUploader
        disabled={actionsDisabled}
        queue={uploadQueue}
      />
      <TextComposer
        disabled={actionsDisabled}
        onSend={(text) =>
          controller.sendText(
            text,
            normalizeSenderLabel(services.storage.getSenderLabel()),
          )
        }
      />
    </section>
  );
}
