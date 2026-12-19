import { formatBytes, formatDateTime } from '../../domain/format';
import type { Entry } from '../../domain/types';

export interface EntryListProps {
  entries: Entry[];
}

const WRAP_STYLE = {
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
} as const;

export function EntryList({ entries }: EntryListProps) {
  return (
    <ol aria-label="房间条目">
      {entries.map((entry) => (
        <li key={entry.id}>
          <div>
            <time dateTime={entry.createdAt}>
              {formatDateTime(entry.createdAt)}
            </time>
            <span>{entry.sourceIp}</span>
            {entry.senderLabel !== null && <span>{entry.senderLabel}</span>}
          </div>
          {entry.kind === 'text' ? (
            <p style={WRAP_STYLE}>{entry.text}</p>
          ) : (
            <div>
              <span style={{ overflowWrap: 'anywhere' }}>
                {entry.file.name}
              </span>
              <span>{formatBytes(entry.file.size)}</span>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
