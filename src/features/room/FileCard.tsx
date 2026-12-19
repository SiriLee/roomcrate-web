import { useRef, useState } from 'react';

import { errorMessage, RoomCrateError } from '../../api/errors';
import { canPreviewInline } from '../../domain/entries';
import { formatBytes, formatDateTime } from '../../domain/format';
import type { FileEntry } from '../../domain/types';
import type { BrowserActions } from '../../platform/browser-actions';
import type { OperationResult } from './useRoomController';

export interface FileCardProps {
  entry: FileEntry;
  previewUrl: string;
  disabled: boolean;
  onDownload(entry: FileEntry): Promise<OperationResult<Blob>>;
  onNotice(message: string): void;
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
        onNotice(errorMessage(result.error));
      }
    } catch (error) {
      onNotice(errorMessage(asRoomCrateError(error)));
    } finally {
      downloadingRef.current = false;
      setDownloading(false);
    }
  }

  return (
    <div>
      <div>
        <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
        <span>{entry.sourceIp}</span>
        {entry.senderLabel !== null && <span>{entry.senderLabel}</span>}
      </div>

      {previewable && !previewFailed && (
        <img
          src={previewUrl}
          alt={entry.file.name}
          onError={() => setFailedPreview({ entry, previewUrl })}
        />
      )}
      {previewable && previewFailed && (
        <p>图片预览加载失败，请尝试刷新或下载文件。</p>
      )}

      <div>
        <span style={{ overflowWrap: 'anywhere' }}>{entry.file.name}</span>
        <span>{formatBytes(entry.file.size)}</span>
      </div>
      <button
        type="button"
        aria-label={`下载 ${entry.file.name}`}
        disabled={disabled || downloading}
        onClick={() => void download()}
      >
        {downloading ? '下载中' : '下载'}
      </button>
    </div>
  );
}
