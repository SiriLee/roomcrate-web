import { useRef, useState } from 'react';

import { RoomCrateError } from '../../api/errors';
import { canPreviewInline } from '../../domain/entries';
import { formatBytes } from '../../domain/format';
import type { FileEntry } from '../../domain/types';
import { useT } from '../../i18n';
import type { BrowserActions } from '../../platform/browser-actions';
import type { OperationResult } from './useRoomController';

export interface FileCardProps {
  entry: FileEntry;
  previewUrl: string;
  disabled: boolean;
  onDownload(entry: FileEntry): Promise<OperationResult<Blob>>;
  onNotice(error: RoomCrateError): void;
  browser: BrowserActions;
}

function asRoomCrateError(error: unknown): RoomCrateError {
  if (error instanceof RoomCrateError) {
    return error;
  }
  return new RoomCrateError({
    kind: 'invalid_response',
    message: error instanceof Error ? error.message : 'Unexpected download error',
  });
}

export function FileCard({
  entry,
  previewUrl,
  disabled,
  onDownload,
  onNotice,
  browser,
}: FileCardProps) {
  const { t } = useT();
  const [failedPreview, setFailedPreview] = useState<{
    entry: FileEntry;
    previewUrl: string;
  } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const downloadingRef = useRef(false);
  const previewable = canPreviewInline(entry.file);
  const previewFailed =
    failedPreview !== null &&
    failedPreview.entry === entry &&
    failedPreview.previewUrl === previewUrl;

  async function download() {
    if (disabled || downloadingRef.current) {
      return;
    }
    downloadingRef.current = true;
    setDownloading(true);
    try {
      const result = await onDownload(entry);
      if (result.ok) {
        browser.downloadBlob(result.value, entry.file.name);
      } else {
        onNotice(result.error);
      }
    } catch (error) {
      onNotice(asRoomCrateError(error));
    } finally {
      downloadingRef.current = false;
      setDownloading(false);
    }
  }

  return (
    <div className="file-card">

      {previewable && !previewFailed && (
        <img
          src={previewUrl}
          alt={entry.file.name}
          onError={() => setFailedPreview({ entry, previewUrl })}
        />
      )}
      {previewable && previewFailed && (
        <p>{t('file.previewFailed')}</p>
      )}

      <div>
        <span style={{ overflowWrap: 'anywhere' }}>{entry.file.name}</span>
        <span>{formatBytes(entry.file.size)}</span>
      </div>
      <button
        type="button"
        aria-label={t('file.downloadAria', { name: entry.file.name })}
        disabled={disabled || downloading}
        onClick={() => void download()}
      >
        {downloading ? t('file.downloading') : t('file.download')}
      </button>
    </div>
  );
}
