import { useRef, useState } from 'react';

import {
  formatHostExport,
  hostExportFileName,
} from '../../domain/host-export';
import type { CreatedRoom } from '../../domain/types';
import type { BrowserActions } from '../../platform/browser-actions';

export interface CreatedRoomPanelProps {
  room: CreatedRoom;
  storageOk: boolean;
  browser: BrowserActions;
  onEnter(): void;
}

export function CreatedRoomPanel({
  room,
  storageOk,
  browser,
  onEnter,
}: CreatedRoomPanelProps) {
  const [status, setStatus] = useState<string | null>(null);
  const copyRequestRef = useRef(0);

  async function copyCredential(
    value: string,
    label: '邀请码' | '管理 token',
  ) {
    const requestId = copyRequestRef.current + 1;
    copyRequestRef.current = requestId;
    const copied = await browser.copyText(value);
    if (requestId !== copyRequestRef.current) {
      return;
    }
    setStatus(
      copied
        ? `已复制${label}`
        : '复制失败，请手动选择对应内容复制。',
    );
  }

  function exportCredentials() {
    const content = formatHostExport(room);
    browser.downloadBlob(
      new Blob([content], { type: 'text/plain;charset=utf-8' }),
      hostExportFileName(room.inviteCode),
    );
  }

  return (
    <section className="created" aria-label="房间已创建">
      <h2>房间已创建</h2>
      <p>请妥善保存管理 token，不要发给其他成员。</p>
      {!storageOk && (
        <p role="alert">
          本机保存失败，请立即自行备份邀请码和管理 token。
        </p>
      )}

      <div>
        <label htmlFor="created-invite-code">邀请码</label>
        <input
          id="created-invite-code"
          readOnly
          value={room.inviteCode}
        />
        <button
          type="button"
          onClick={() => void copyCredential(room.inviteCode, '邀请码')}
        >
          复制邀请码
        </button>
      </div>

      <div>
        <label htmlFor="created-host-token">管理 token</label>
        <input
          id="created-host-token"
          readOnly
          value={room.hostToken}
        />
        <button
          type="button"
          onClick={() => void copyCredential(room.hostToken, '管理 token')}
        >
          复制管理 token
        </button>
      </div>

      {status !== null && <p role="status">{status}</p>}

      <button type="button" onClick={exportCredentials}>
        导出管理凭证
      </button>
      <button type="button" onClick={onEnter}>
        进入房间
      </button>
    </section>
  );
}
