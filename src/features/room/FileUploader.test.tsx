import {
  createEvent,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { RoomCrateError } from '../../api/errors';
import type { UploadItem, UploadQueueController } from './useUploadQueue';
import { FileUploader } from './FileUploader';

function file(name: string): File {
  return new File([name], name, { type: 'text/plain' });
}

function uploadItem(
  id: string,
  name: string,
  status: UploadItem['status'],
  error: RoomCrateError | null = null,
): UploadItem {
  return { id, file: file(name), status, error };
}

function createQueue(
  overrides: Partial<UploadQueueController> = {},
): UploadQueueController & {
  addFiles: ReturnType<typeof vi.fn>;
  retryFailed: ReturnType<typeof vi.fn>;
} {
  return {
    items: [],
    busy: false,
    addFiles: vi.fn().mockResolvedValue(undefined),
    retryFailed: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as UploadQueueController & {
    addFiles: ReturnType<typeof vi.fn>;
    retryFailed: ReturnType<typeof vi.fn>;
  };
}

describe('FileUploader selection and drop', () => {
  it('uses a multiple file input without directory selection and allows selecting the same file again', async () => {
    const user = userEvent.setup();
    const queue = createQueue();
    render(<FileUploader disabled={false} queue={queue} />);
    const input = screen.getByLabelText('选择文件上传');
    const chosen = file('same.txt');

    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('multiple');
    expect(input).not.toHaveAttribute('webkitdirectory');
    expect(input).not.toHaveAttribute('directory');

    await user.upload(input, chosen);
    expect(queue.addFiles).toHaveBeenCalledTimes(1);
    expect(queue.addFiles).toHaveBeenLastCalledWith([chosen]);
    expect(input).toHaveValue('');

    await user.upload(input, chosen);
    expect(queue.addFiles).toHaveBeenCalledTimes(2);
    expect(queue.addFiles).toHaveBeenLastCalledWith([chosen]);
  });

  it('prevents default on drop and passes only collected non-directory files', () => {
    const queue = createQueue();
    render(<FileUploader disabled={false} queue={queue} />);
    const zone = screen.getByLabelText('拖放文件区域');
    const ordinary = file('ordinary.txt');
    const directory = file('folder-as-file');
    const dataTransfer = {
      items: [
        {
          kind: 'file',
          getAsFile: () => ordinary,
          webkitGetAsEntry: () => ({ isDirectory: false }),
        },
        {
          kind: 'file',
          getAsFile: () => directory,
          webkitGetAsEntry: () => ({ isDirectory: true }),
        },
      ],
      files: [ordinary, directory],
    } as unknown as DataTransfer;
    const event = createEvent.drop(zone, { dataTransfer });
    const preventDefault = vi.spyOn(event, 'preventDefault');

    fireEvent(zone, event);

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(queue.addFiles).toHaveBeenCalledTimes(1);
    expect(queue.addFiles).toHaveBeenCalledWith([ordinary]);
  });
});

describe('FileUploader status and disablement', () => {
  it('shows queued, uploading, and failed files with errors, hides done files, and retries manually', async () => {
    const user = userEvent.setup();
    const error = new RoomCrateError({
      kind: 'api',
      status: 413,
      code: 'content_too_large',
      message: '文件过大，无法上传',
    });
    const queue = createQueue({
      items: [
        uploadItem('q', 'queued.txt', 'queued'),
        uploadItem('u', 'uploading.txt', 'uploading'),
        uploadItem('f', 'failed.txt', 'failed', error),
        uploadItem('d', 'done.txt', 'done'),
      ],
    });
    render(<FileUploader disabled={false} queue={queue} />);

    expect(screen.getByText('queued.txt')).toBeInTheDocument();
    expect(screen.getByText('uploading.txt')).toBeInTheDocument();
    expect(screen.getByText('failed.txt')).toBeInTheDocument();
    expect(screen.queryByText('done.txt')).toBeNull();
    expect(screen.getByText('排队中')).toBeInTheDocument();
    expect(screen.getByText('上传中')).toBeInTheDocument();
    expect(screen.getByText('上传失败')).toBeInTheDocument();
    expect(screen.getByText('文件过大，无法上传')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '重试失败文件' }));
    expect(queue.retryFailed).toHaveBeenCalledTimes(1);
  });

  it('blocks new selection, drops, and retry while busy, then allows manual retry after the batch ends', async () => {
    const user = userEvent.setup();
    const error = new RoomCrateError({ kind: 'network', message: 'offline' });
    const queue = createQueue({
      busy: true,
      items: [uploadItem('f', 'failed.txt', 'failed', error)],
    });
    const { rerender } = render(<FileUploader disabled={false} queue={queue} />);
    const input = screen.getByLabelText('选择文件上传');
    const zone = screen.getByLabelText('拖放文件区域');
    const dataTransfer = { files: [file('dropped.txt')] } as unknown as DataTransfer;

    expect(input).toBeDisabled();
    fireEvent.drop(zone, { dataTransfer });
    expect(queue.addFiles).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '重试失败文件' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '重试失败文件' }));
    expect(queue.retryFailed).not.toHaveBeenCalled();

    rerender(<FileUploader disabled={false} queue={{ ...queue, busy: false }} />);
    expect(screen.getByRole('button', { name: '重试失败文件' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: '重试失败文件' }));
    expect(queue.retryFailed).toHaveBeenCalledTimes(1);
  });

  it('disables selection, drop, and retry when the parent disables the uploader', async () => {
    const user = userEvent.setup();
    const queue = createQueue({
      items: [
        uploadItem(
          'f',
          'failed.txt',
          'failed',
          new RoomCrateError({ kind: 'network', message: 'offline' }),
        ),
      ],
    });
    render(<FileUploader disabled queue={queue} />);
    const zone = screen.getByLabelText('拖放文件区域');
    const dataTransfer = { files: [file('dropped.txt')] } as unknown as DataTransfer;

    expect(screen.getByLabelText('选择文件上传')).toBeDisabled();
    fireEvent.drop(zone, { dataTransfer });
    expect(queue.addFiles).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '重试失败文件' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '重试失败文件' }));
    expect(queue.retryFailed).not.toHaveBeenCalled();
  });
});

it('accepts files on the entire conversation and blocks navigation outside it', () => {
  const queue = createQueue();
  render(<div className="conversation">
    <p>消息列表</p>
    <FileUploader disabled={false} queue={queue} />
  </div>);
  const item = file('sample.txt');
  const dataTransfer = { types: ['Files'], files: [item] };
  const target = screen.getByText('消息列表');
  expect(fireEvent.dragOver(target, { dataTransfer })).toBe(false);
  expect(screen.getByRole('status')).toHaveTextContent('松开即可上传');
  expect(fireEvent.drop(document.body, { dataTransfer })).toBe(false);
  expect(queue.addFiles).not.toHaveBeenCalled();
  expect(screen.queryByRole('status')).toBeNull();
  expect(fireEvent.drop(target, { dataTransfer })).toBe(false);
  expect(queue.addFiles).toHaveBeenCalledExactlyOnceWith([item]);
  expect(fireEvent.drop(target, { dataTransfer: { types: ['text/plain'] } })).toBe(true);
});
