import { useRef, useState } from 'react';

import { errorMessage, RoomCrateError } from '../../api/errors';
import type { OperationResult } from './useRoomController';

export interface HostControlsProps {
  disabled: boolean;
  onClose(): Promise<OperationResult>;
}

export function HostControls({ disabled, onClose }: HostControlsProps) {
  const [confirming, setConfirming] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
        setError(errorMessage(result.error));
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
      setError(errorMessage(normalized));
    } finally {
      closingRef.current = false;
      setClosing(false);
    }
  }

  return (
    <div>
      {!confirming && (
        <button type="button" disabled={disabled} onClick={requestClose}>
          关闭房间
        </button>
      )}
      {confirming && (
        <section role="alertdialog" aria-label="确认关闭房间">
          <p>关闭后房间和全部内容立即销毁，不可恢复。</p>
          {closing && <p role="status">正在关闭……</p>}
          {error !== null && <p role="alert">{error}</p>}
          <button
            type="button"
            disabled={disabled || closing}
            onClick={() => void confirmClose()}
          >
            确认关闭房间
          </button>
          <button
            type="button"
            disabled={closing}
            onClick={cancelClose}
          >
            取消关闭
          </button>
        </section>
      )}
    </div>
  );
}
