import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../../api/errors';
import { useT, type TranslationKey } from '../../i18n';
import { collectDroppedFiles } from './upload-files';
import type {
  UploadQueueController,
  UploadStatus,
} from './useUploadQueue';

export interface FileUploaderProps {
  disabled: boolean;
  queue: UploadQueueController;
}

const STATUS_KEYS: Record<UploadStatus, TranslationKey> = {
  queued: 'uploader.status.queued',
  uploading: 'uploader.status.uploading',
  done: 'uploader.status.done',
  failed: 'uploader.status.failed',
};

export function FileUploader({ disabled, queue }: FileUploaderProps) {
  const { t } = useT();
  const newSelectionBlocked = disabled || queue.busy;
  const visibleItems = queue.items.filter((item) => item.status !== 'done');
  const hasFailed = queue.items.some((item) => item.status === 'failed');

  function selectFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (disabled || queue.busy || files.length === 0) {
      return;
    }
    void queue.addFiles(files);
  }

  const root = useRef<HTMLElement>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const target = root.current?.closest('.conversation') ?? root.current;
    const reset = () => setDragging(false);
    function handle(event: DragEvent) {
      const data = event.dataTransfer;
      if (!data || (!data.types?.includes('Files') && !data.files?.length)) return;
      event.preventDefault();
      const inside = event.target instanceof Node && target?.contains(event.target);
      const allowed = inside && !newSelectionBlocked;
      if (event.type === 'drop') {
        reset();
        if (!allowed) return;
        const files = collectDroppedFiles(data);
        if (files.length) void queue.addFiles(files);
      } else {
        data.dropEffect = allowed ? 'copy' : 'none';
        setDragging(Boolean(inside));
      }
    }
    function leave(event: DragEvent) {
      if (!event.relatedTarget) reset();
    }
    window.addEventListener('dragenter', handle);
    window.addEventListener('dragover', handle);
    window.addEventListener('drop', handle);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragend', reset);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('dragenter', handle);
      window.removeEventListener('dragover', handle);
      window.removeEventListener('drop', handle);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragend', reset);
      window.removeEventListener('blur', reset);
    };
  }, [newSelectionBlocked, queue]);

  return (
    <section ref={root} className="uploader" aria-label={t('uploader.sectionAria')}>
      <label htmlFor="room-file-upload" title={t('uploader.select')}><span className="visually-hidden">{t('uploader.select')}</span></label>
      <input
        id="room-file-upload"
        type="file"
        multiple
        disabled={newSelectionBlocked}
        onChange={selectFiles}
      />
      <div className="drop-target" aria-label={t('uploader.dropZone')}>
        {t('uploader.dropHere')}
      </div>
      {dragging && (
        <aside className="drop-overlay" role="status">
          {disabled
            ? t('uploader.unavailable')
            : queue.busy
              ? t('uploader.wait')
              : t('uploader.release')}
        </aside>
      )}

      {visibleItems.length > 0 && (
        <ul aria-label={t('uploader.queueAria')}>
          {visibleItems.map((item) => (
            <li key={item.id}>
              <span>{item.file.name}</span>
              <span>{t(STATUS_KEYS[item.status])}</span>
              {item.status === 'failed' && item.error !== null && (
                <p>{errorMessage(item.error, t)}</p>
              )}
            </li>
          ))}
        </ul>
      )}

      {hasFailed && (
        <button
          type="button"
          disabled={disabled || queue.busy}
          onClick={() => void queue.retryFailed()}
        >
          {t('uploader.retry')}
        </button>
      )}
    </section>
  );
}
