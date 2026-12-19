import { buildPreviewUrl, type RuntimeConfig } from '../../app-config';
import { formatDateTime } from '../../domain/format';
import type { Entry, FileEntry } from '../../domain/types';
import type { BrowserActions } from '../../platform/browser-actions';
import { FileCard } from './FileCard';
import type { OperationResult } from './useRoomController';

export interface EntryListProps {
  entries: Entry[];
  inviteCode: string;
  config: RuntimeConfig;
  canManage: boolean;
  onDelete?(entry: Entry): void;
  disabled: boolean;
  onDownload(entry: FileEntry): Promise<OperationResult<Blob>>;
  onNotice(message: string): void;
  browser: BrowserActions;
}

const WRAP_STYLE = {
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
} as const;

export function EntryList({
  entries,
  inviteCode,
  config,
  canManage,
  onDelete,
  disabled,
  onDownload,
  onNotice,
  browser,
}: EntryListProps) {
  return (
    <ol aria-label="房间条目">
      {entries.map((entry) => (
        <li key={entry.id}>
          {entry.kind === 'text' ? (
            <>
              <div>
                <time dateTime={entry.createdAt}>
                  {formatDateTime(entry.createdAt)}
                </time>
                <span>{entry.sourceIp}</span>
                {entry.senderLabel !== null && (
                  <span>{entry.senderLabel}</span>
                )}
              </div>
              <p style={WRAP_STYLE}>{entry.text}</p>
            </>
          ) : (
            <FileCard
              entry={entry}
              previewUrl={buildPreviewUrl(
                config,
                inviteCode,
                entry.file.url,
              )}
              disabled={disabled}
              onDownload={onDownload}
              onNotice={onNotice}
              browser={browser}
            />
          )}
          {canManage && onDelete && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onDelete(entry)}
            >
              删除条目
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}
