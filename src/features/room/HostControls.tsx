import { useRef, useState } from 'react';

import { errorMessage, RoomCrateError } from '../../api/errors';
import { useT } from '../../i18n';
import type { OperationResult } from './useRoomController';

export interface HostControlsProps {
  disabled: boolean;
  onClose(): Promise<OperationResult>;
}

export function HostControls({ disabled, onClose }: HostControlsProps) {
  const { t } = useT();
  const [confirming, setConfirming] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<RoomCrateError | null>(null);
  const closingRef = useRef(false);

  function requestClose() {
    if (disabled || closingRef.current) {
      return;
    }
    setError(null);
    setConfirming(true);
  }

  function cancelClose() {
    if (closingRef.current) {
      return;
    }
    setError(null);
    setConfirming(false);
  }

  async function confirmClose() {
    if (disabled || closingRef.current) {
      return;
    }
    closingRef.current = true;
    setClosing(true);
    setError(null);
    try {
      const result = await onClose();
      if (result.ok) {
        setConfirming(false);
      } else {
        setError(result.error);
      }
    } catch (caught) {
      const normalized =
        caught instanceof RoomCrateError
          ? caught
          : new RoomCrateError({
              kind: 'invalid_response',
              message:
                caught instanceof Error
                  ? caught.message
                  : 'Unexpected close-room error',
            });
      setError(normalized);
    } finally {
      closingRef.current = false;
      setClosing(false);
    }
  }

  return (
    <div>
      {!confirming && (
        <button type="button" disabled={disabled} onClick={requestClose}>
          {t('host.close')}
        </button>
      )}
      {confirming && (
        <section role="alertdialog" aria-label={t('host.confirmDialogAria')}>
          <p>{t('host.warning')}</p>
          {closing && <p role="status">{t('host.closing')}</p>}
          {error !== null && <p role="alert">{errorMessage(error, t)}</p>}
          <button
            type="button"
            disabled={disabled || closing}
            onClick={() => void confirmClose()}
          >
            {t('host.confirm')}
          </button>
          <button
            type="button"
            disabled={closing}
            onClick={cancelClose}
          >
            {t('host.cancel')}
          </button>
        </section>
      )}
    </div>
  );
}
