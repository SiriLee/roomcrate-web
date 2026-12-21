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

  function dropFiles(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (disabled || queue.busy) {
      return;
    }
    const files = collectDroppedFiles(event.dataTransfer);
    if (files.length > 0) {
      void queue.addFiles(files);
    }
  }

  return (
    <section className="uploader" aria-label="文件上传">
      <label htmlFor="room-file-upload" title="选择文件上传"><span className="visually-hidden">选择文件上传</span></label>
      <input
        id="room-file-upload"
        type="file"
        multiple
        disabled={newSelectionBlocked}
        onChange={selectFiles}
      />
      <div
        aria-label="拖放文件区域"
        onDragOver={(event) => event.preventDefault()}
        onDrop={dropFiles}
      >
        将文件拖放到此处
      </div>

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
