import { useRef, useState } from 'react';

import {
  errorMessage,
  isHostInvalid,
  isRoomUnavailable,
} from '../../api/errors';
import { normalizeSenderLabel } from '../../domain/entries';
import { formatDateTime } from '../../domain/format';
import { formatHistory } from '../../domain/history';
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

const ROOM_UNAVAILABLE_MESSAGE = '房间不存在或已关闭，请确认邀请码';

export interface RoomScreenProps {
  inviteCode: string;
  hostToken: string | null;
  initialSnapshot: RoomSnapshot;
  notice: string | null;
  services: AppServices;
  onBack?(): void;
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
  const copyRequestRef = useRef(0);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [managementOpen, setManagementOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Entry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const uploadQueue = useUploadQueue({
    uploadOne: (file, senderLabel) =>
      controller.uploadFile(file, senderLabel),
    commitEntries: (entries) => controller.commitUploadedEntries(entries),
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
        ? '已复制邀请码'
        : '复制失败，请手动选择邀请码复制。',
    );
  }

  async function handleCloseRoom(): Promise<OperationResult> {
    const result = await controller.closeRoom();
    if (result.ok) {
      props.onClosed();
    }
    return result;
  }

  function toggleManagement() {
    if (deletingRef.current) {
      return;
    }
    if (pendingDelete !== null) {
      setActionNotice(null);
    }
    setPendingDelete(null);
    setManagementOpen((open) => !open);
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
        setActionNotice(errorMessage(result.error));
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
    ? ROOM_UNAVAILABLE_MESSAGE
    : state.refreshError !== null
      ? errorMessage(state.refreshError)
      : null;
  const actionsDisabled = state.unavailable || state.closed;
  const canManage =
    Boolean(hostToken) &&
    !state.hostInvalid &&
    !state.unavailable &&
    !state.closed;
  const deletionControlsVisible = canManage && managementOpen;

  return (
    <section className="room" aria-label="房间">
      <RoomSidebar>
        {props.onBack && (
          <button disabled={uploadQueue.busy || deleting} onClick={props.onBack}>
            ← 首页
          </button>
        )}
        <div className="room-details">
          <small>邀请码</small>
          <code>{inviteCode}</code>
          <small>{formatDateTime(initialSnapshot.room.expiresAt)} 到期</small>
          <button onClick={() => void copyInviteCode()}>复制邀请码</button>
          {copyStatus !== null && <p role="status">{copyStatus}</p>}
        </div>
        <div className="room-tools">
          <small>房间工具</small>
          <button disabled={!state.entries.length} onClick={() =>
            services.browser.downloadBlob(
              new Blob([formatHistory(state.entries)], { type: 'application/json' }),
              'roomcrate-' + new Date().toISOString().slice(0, 10) + '.json',
            )
          }>导出记录</button>
          {canManage && (
            <button
              disabled={deleting}
              aria-pressed={managementOpen}
              onClick={event => {
                toggleManagement();
                event.currentTarget.closest('dialog')?.close();
              }}
            >
              管理入口
            </button>
          )}
        </div>
        <div className="room-exit">
          <button onClick={props.onLeaveLocal}>离开并忘记房间</button>
          {canManage && (
            <HostControls disabled={deleting} onClose={handleCloseRoom} />
          )}
        </div>
      </RoomSidebar>
      <div className="conversation">
        <header>
          <h2>房间会话</h2>
          <span className="role">{canManage ? '房主' : '成员'}</span>
          <button
            disabled={state.refreshing || state.unavailable}
            onClick={() => void controller.refresh()}
          >
            刷新
          </button>
        </header>
        {deletionControlsVisible && (
          <button className="manage-done" disabled={deleting} onClick={toggleManagement}>
            结束管理
          </button>
        )}
        {notice !== null && <p role="status">{notice}</p>}
        {roomError !== null && <p role="alert">{roomError}</p>}
        {actionNotice !== null && !state.unavailable && (
          <p role="alert">{actionNotice}</p>
        )}
        {state.hostInvalid && (
          <p role="alert">管理凭证无效，已隐藏全部管理操作。</p>
        )}

        {canManage && pendingDelete !== null && (
          <section role="alertdialog" aria-label="确认删除条目">
            <p>删除后不可恢复。确认删除这条内容吗？</p>
            {deleting && <p role="status">正在删除……</p>}
            <button
              type="button"
              disabled={deleting}
              onClick={() => void confirmDelete()}
            >
              确认删除
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={cancelDelete}
            >
              取消删除
            </button>
          </section>
        )}

        <Timeline>
          {!state.entries.length && <p className="empty">还没有内容，发送文字或上传文件开始分享。</p>}
          <EntryList
            entries={state.entries}
            inviteCode={inviteCode}
            config={services.config}
            canManage={deletionControlsVisible}
            onDelete={
              deletionControlsVisible ? (entry) => requestDelete(entry) : undefined
            }
            disabled={actionsDisabled}
            onDownload={(entry) => {
              setActionNotice(null);
              return controller.downloadFile(entry);
            }}
            onNotice={setActionNotice}
            browser={services.browser}
          />
        </Timeline>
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
      </div>
    </section>
  );
}
