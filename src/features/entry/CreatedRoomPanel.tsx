import { useRef, useState } from 'react';

import {
  formatHostExport,
  hostExportFileName,
} from '../../domain/host-export';
import type { CreatedRoom } from '../../domain/types';
import { useT, type TranslationKey } from '../../i18n';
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
  const { t } = useT();
  const [status, setStatus] = useState<TranslationKey | null>(null);
  const copyRequestRef = useRef(0);

  async function copyCredential(
    value: string,
    label: 'inviteCode' | 'hostToken',
  ) {
    const requestId = copyRequestRef.current + 1;
    copyRequestRef.current = requestId;
    const copied = await browser.copyText(value);
    if (requestId !== copyRequestRef.current) {
      return;
    }
    setStatus(
      copied
        ? label === 'inviteCode'
          ? 'copy.inviteSuccess'
          : 'copy.hostTokenSuccess'
        : 'copy.credentialFailed',
    );
  }

  function exportCredentials() {
    const content = formatHostExport(room, t);
    browser.downloadBlob(
      new Blob([content], { type: 'text/plain;charset=utf-8' }),
      hostExportFileName(room.inviteCode),
    );
  }

  return (
    <section className="created" aria-label={t('created.sectionAria')}>
      <h2>{t('created.title')}</h2>
      <p>{t('created.saveWarning')}</p>
      {!storageOk && (
        <p role="alert">
          {t('created.saveFailed')}
        </p>
      )}

      <div>
        <label htmlFor="created-invite-code">{t('common.inviteCode')}</label>
        <input
          id="created-invite-code"
          readOnly
          value={room.inviteCode}
        />
        <button
          type="button"
          onClick={() => void copyCredential(room.inviteCode, 'inviteCode')}
        >
          {t('common.copyInviteCode')}
        </button>
      </div>

      <div>
        <label htmlFor="created-host-token">{t('common.hostToken')}</label>
        <input
          id="created-host-token"
          readOnly
          value={room.hostToken}
        />
        <button
          type="button"
          onClick={() => void copyCredential(room.hostToken, 'hostToken')}
        >
          {t('common.copyHostToken')}
        </button>
      </div>

      {status !== null && <p role="status">{t(status)}</p>}

      <button type="button" onClick={exportCredentials}>
        {t('created.export')}
      </button>
      <button type="button" onClick={onEnter}>
        {t('created.enter')}
      </button>
    </section>
  );
}
