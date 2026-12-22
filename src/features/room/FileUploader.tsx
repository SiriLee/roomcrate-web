import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../../api/errors';
import { collectDroppedFiles } from './upload-files';
import type {
  UploadQueueController,
  UploadStatus,
} from './useUploadQueue';

export interface FileUploaderProps {
  disabled: boolean;
  queue: UploadQueueController;
}

const STATUS_LABELS: Record<UploadStatus, string> = {
  queued: '排队中',
  uploading: '上传中',
  done: '上传完成',
  failed: '上传失败',
};

export function FileUploader({ disabled, queue }: FileUploaderProps) {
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
    <section ref={root} className="uploader" aria-label="文件上传">
      <label htmlFor="room-file-upload" title="选择文件上传"><span className="visually-hidden">选择文件上传</span></label>
      <input
        id="room-file-upload"
        type="file"
        multiple
        disabled={newSelectionBlocked}
        onChange={selectFiles}
      />
      <div className="drop-target" aria-label="拖放文件区域">
        拖放文件到聊天区
      </div>
      {dragging && (
        <aside className="drop-overlay" role="status">
          {disabled ? '房间不可用' : queue.busy ? '请等待当前上传完成' : '松开即可上传到此房间'}
        </aside>
      )}

      {visibleItems.length > 0 && (
        <ul aria-label="上传队列">
          {visibleItems.map((item) => (
            <li key={item.id}>
              <span>{item.file.name}</span>
              <span>{STATUS_LABELS[item.status]}</span>
              {item.status === 'failed' && item.error !== null && (
                <p>{errorMessage(item.error)}</p>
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
          重试失败文件
        </button>
      )}
    </section>
  );
}
