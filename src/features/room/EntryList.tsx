import { avatars } from '../../platform/appearance';
import { useLayoutEffect, useRef, useState } from 'react';
import { buildPreviewUrl, type RuntimeConfig } from '../../app-config';
import type { RoomCrateError } from '../../api/errors';
import { formatDateTime, formatMessageTime } from '../../domain/format';
import type { Entry, FileEntry } from '../../domain/types';
import { useT, type Translate } from '../../i18n';
import type { BrowserActions } from '../../platform/browser-actions';
import { FileCard } from './FileCard';
import type { OperationResult } from './useRoomController';

export interface EntryListProps {
  entries: Entry[];
  localAvatars: ReadonlyMap<string, string>;
  inviteCode: string;
  config: RuntimeConfig;
  canManage: boolean;
  onDelete?(entry: Entry): void;
  disabled: boolean;
  onDownload(entry: FileEntry): Promise<OperationResult<Blob>>;
  onNotice(error: RoomCrateError): void;
  browser: BrowserActions;
}

function sender(entry: Entry, t: Translate) {
  const label = entry.senderLabel?.trim();
  let hash = 0;
  for (const char of label || entry.sourceIp) {
    hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0;
  }
  return {
    name:
      label ||
      t('entryList.device', {
        number: (hash % 1000).toString().padStart(3, '0'),
      }),
    hash,
  };
}

function assignTones(entries: Entry[], t: Translate) {
  const tones = new Map<string, number>();
  const used = new Set<number>();
  for (const entry of entries) {
    const { name, hash } = sender(entry, t);
    if (tones.has(name)) continue;
    let tone = hash % 8;
    while (used.size < 8 && used.has(tone)) tone = (tone + 1) % 8;
    tones.set(name, tone);
    used.add(tone);
  }
  return tones;
}

type Anchor = { id: string; x: number; y: number; trigger: HTMLElement };

function MessageDetails({ entry, anchor, onDelete, dismiss }: {
  entry: Entry;
  anchor: Anchor;
  onDelete?: (entry: Entry) => void;
  dismiss(): void;
}) {
  const { t, locale } = useT();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current!;
    panel.style.left = Math.max(8, Math.min(anchor.x, innerWidth - panel.offsetWidth - 8)) + 'px';
    panel.style.top = Math.max(8, Math.min(anchor.y, innerHeight - panel.offsetHeight - 8)) + 'px';
    panel.focus({ preventScroll: true });
    const close = () => {
      if (document.activeElement instanceof HTMLElement && panel.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    };
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [anchor]);

  return (
    <div className="message-details" ref={ref} role="group" aria-label={t('entryList.messageInfo')} tabIndex={-1}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) dismiss();
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          dismiss();
          anchor.trigger.focus({ preventScroll: true });
        }
      }}>
      <strong>{sender(entry, t).name}</strong>
      <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt, locale)}</time>
      <span>{entry.sourceIp}</span>
      {onDelete && <button onMouseDown={event => event.preventDefault()}
        onClick={() => { dismiss(); onDelete(entry); }}>{t('entryList.delete')}</button>}
    </div>
  );
}

export function EntryList({
  entries, localAvatars, inviteCode, config, canManage, onDelete, disabled, onDownload, onNotice, browser,
}: EntryListProps) {
  const { t, locale } = useT();
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const tones = assignTones(entries, t);
  return (
    <ol aria-label={t('entryList.listAria')}>
      {entries.map(entry => {
        const { name, hash } = sender(entry, t);
        const localAvatar = localAvatars.get(entry.id);
        const open = anchor?.id === entry.id;
        const time = formatMessageTime(entry.createdAt, locale);
        return (
          <li key={entry.id} onContextMenu={event => {
            if (window.getSelection()?.toString() || event.target instanceof HTMLImageElement) return;
            event.preventDefault();
            const trigger = event.currentTarget.querySelector<HTMLButtonElement>('.more')!;
            setAnchor({ id: entry.id, x: event.clientX, y: event.clientY, trigger });
          }}>
            <div className="sender" data-tone={tones.get(name)} title={name}>
              <span aria-hidden="true">{localAvatar ?? avatars[hash % avatars.length]}</span>
              {localAvatar && canManage && (
                <span className="crown" role="img" aria-label={t('entryList.ownerBadge')} title={t('entryList.ownerTitle')}>♛</span>
              )}
              <bdi>{name}</bdi>
            </div>
            {entry.kind === 'text' ? (
              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{entry.text}</p>
            ) : (
              <FileCard
                entry={entry}
                previewUrl={buildPreviewUrl(config, inviteCode, entry.file.url)}
                disabled={disabled}
                onDownload={onDownload}
                onNotice={onNotice}
                browser={browser}
              />
            )}
            <button className="more" aria-label={canManage ? t('entryList.manage') : t('entryList.detail')}
              aria-description={t('entryList.sentAt', { time })}
              onMouseDown={event => { if (open) event.preventDefault(); }}
              aria-expanded={open} onClick={event => {
                const trigger = event.currentTarget;
                const { right, bottom } = trigger.getBoundingClientRect();
                setAnchor(open ? null : { id: entry.id, x: right - 220, y: bottom, trigger });
              }}>
              <time dateTime={entry.createdAt}>{time}</time>
              <span aria-hidden="true">⋯</span>
            </button>
            {open && <MessageDetails entry={entry} anchor={anchor}
              onDelete={canManage && !disabled ? onDelete : undefined}
              dismiss={() => setAnchor(null)} />}
          </li>
        );
      })}
    </ol>
  );
}
