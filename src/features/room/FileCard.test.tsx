import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, type Mock } from 'vitest';

import { RoomCrateError } from '../../api/errors';
import { formatBytes } from '../../domain/format';
import type { FileEntry, FileInfo } from '../../domain/types';
import type { BrowserActions } from '../../platform/browser-actions';
import type { OperationResult } from './useRoomController';
import { FileCard } from './FileCard';

type DownloadMock = Mock<
  (entry: FileEntry) => Promise<OperationResult<Blob>>
>;

function fileEntry(overrides: Partial<FileInfo> = {}): FileEntry {
  return {
    id: 'e_file',
    seq: 1,
    kind: 'file',
    createdAt: '2026-12-18T03:06:00Z',
    senderLabel: 'Alice',
    sourceIp: '192.168.1.109',
    file: {
      name: 'report.pdf',
      size: 1536,
      mime: 'application/pdf',
      previewable: false,
      url: '/api/v1/files/e_file',
      ...overrides,
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function setup(
  entry: FileEntry,
  overrides: {
    disabled?: boolean;
    previewUrl?: string;
    onDownload?: DownloadMock;
  } = {},
) {
  const onDownload = (overrides.onDownload ??
    vi.fn().mockResolvedValue({
      ok: true,
      value: new Blob(['file bytes']),
    })) as unknown as DownloadMock;
  const onNotice = vi.fn();
  const browser: BrowserActions = {
    copyText: vi.fn(),
    downloadBlob: vi.fn(),
  };
  const previewUrl =
    overrides.previewUrl ??
    'https://api.example.test/api/v1/files/e_file?code=K7Q2M9';
  const utils = render(
    <FileCard
      entry={entry}
      previewUrl={previewUrl}
      disabled={overrides.disabled ?? false}
      onDownload={onDownload}
      onNotice={onNotice}
      browser={browser}
    />,
  );
  return { onDownload, onNotice, browser, previewUrl, ...utils };
}

describe('FileCard preview and metadata', () => {
  it('renders metadata and an img only for a previewable bitmap with the supplied preview URL', () => {
    const entry = fileEntry({
      name: 'photo.png',
      size: 1536,
      mime: 'image/png',
      previewable: true,
      url: '/api/v1/files/e_file',
    });
    const { container, previewUrl, onDownload } = setup(entry);

    const image = screen.getByRole('img', { name: 'photo.png' });
    expect(image).toHaveAttribute('src', previewUrl);
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(screen.getByText('photo.png')).toBeInTheDocument();
    expect(screen.getByText('1.5 KiB')).toBeInTheDocument();
    expect(screen.getByText('192.168.1.109')).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText((_, element) => {
      return element?.tagName === 'TIME' && element.getAttribute('dateTime') === entry.createdAt;
    })).toBeInTheDocument();
    expect(onDownload).not.toHaveBeenCalled();
    expect(container.querySelector('iframe, object, embed')).toBeNull();
  });

  it('replaces a failed preview with a manual-retry hint while keeping download available', async () => {
    const user = userEvent.setup();
    const entry = fileEntry({
      name: 'photo.png',
      mime: 'image/png',
      previewable: true,
    });
    const { browser } = setup(entry);
    const image = screen.getByRole('img', { name: 'photo.png' });

    fireEvent.error(image);

    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/图片预览加载失败.*刷新或下载/)).toBeInTheDocument();
    const downloadButton = screen.getByRole('button', { name: '下载 photo.png' });
    expect(downloadButton).toBeEnabled();

    await user.click(downloadButton);
    expect(browser.downloadBlob).toHaveBeenCalledTimes(1);
  });

  it('retries the preview for a refreshed entry with the same id while retaining the failure for unrelated rerenders', () => {
    const entry = fileEntry({
      name: 'photo.png',
      mime: 'image/png',
      previewable: true,
    });
    const { rerender, previewUrl, browser, onDownload, onNotice } = setup(entry);

    fireEvent.error(screen.getByRole('img', { name: 'photo.png' }));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/图片预览加载失败/)).toBeInTheDocument();

    rerender(
      <FileCard
        entry={entry}
        previewUrl={previewUrl}
        disabled
        onDownload={onDownload}
        onNotice={onNotice}
        browser={browser}
      />,
    );
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/图片预览加载失败/)).toBeInTheDocument();

    const refreshedEntry: FileEntry = {
      ...entry,
      senderLabel: 'Bob',
    };
    rerender(
      <FileCard
        entry={refreshedEntry}
        previewUrl={previewUrl}
        disabled={false}
        onDownload={onDownload}
        onNotice={onNotice}
        browser={browser}
      />,
    );
    const retriedImage = screen.getByRole('img', { name: 'photo.png' });
    expect(retriedImage).toHaveAttribute('src', previewUrl);
    expect(screen.queryByText(/图片预览加载失败/)).toBeNull();
    expect(screen.getByText('Bob')).toBeInTheDocument();
  });

  it('retries the preview when only the preview URL changes', () => {
    const entry = fileEntry({
      name: 'photo.png',
      mime: 'image/png',
      previewable: true,
    });
    const { rerender, previewUrl, browser, onDownload, onNotice } = setup(entry);

    fireEvent.error(screen.getByRole('img', { name: 'photo.png' }));
    expect(screen.queryByRole('img')).toBeNull();
    const newPreviewUrl =
      'https://api.example.test/api/v1/files/e_file?code=NEWCODE';
    rerender(
      <FileCard
        entry={entry}
        previewUrl={newPreviewUrl}
        disabled={false}
        onDownload={onDownload}
        onNotice={onNotice}
        browser={browser}
      />,
    );

    expect(screen.getByRole('img', { name: 'photo.png' })).toHaveAttribute(
      'src',
      newPreviewUrl,
    );
    expect(screen.queryByText(/图片预览加载失败/)).toBeNull();
    expect(previewUrl).not.toBe(newPreviewUrl);
  });

  it.each([
    ['bitmap marked not previewable', { name: 'photo.png', mime: 'image/png', previewable: false }],
    ['SVG marked previewable', { name: 'vector.svg', mime: 'image/svg+xml', previewable: true }],
    ['HTML marked previewable', { name: 'fake.jpg', mime: 'text/html', previewable: true }],
    ['zero-byte bitmap marked not previewable', { name: 'empty.png', size: 0, mime: 'image/png', previewable: false }],
    ['octet-stream renamed to png', { name: 'fake.png', mime: 'application/octet-stream', previewable: false }],
  ])('never creates active content for %s', (_label, overrides) => {
    const entry = fileEntry(overrides);
    const { container } = setup(entry);

    expect(container.querySelector('img, iframe, object, embed')).toBeNull();
    expect(screen.getByText(entry.file.name)).toBeInTheDocument();
    expect(screen.getByText(formatBytes(entry.file.size))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `下载 ${entry.file.name}` })).toBeEnabled();
  });
});

describe('FileCard controlled downloading', () => {
  it('prevents concurrent downloads, shows pending state, and passes the blob and cleaned filename', async () => {
    const user = userEvent.setup();
    const entry = fileEntry({ name: 'report.final.pdf' });
    const pending = deferred<OperationResult<Blob>>();
    const onDownload = vi.fn(() => pending.promise);
    const { browser } = setup(entry, { onDownload });
    const button = screen.getByRole('button', { name: '下载 report.final.pdf' });

    await user.click(button);
    expect(onDownload).toHaveBeenCalledTimes(1);
    expect(onDownload).toHaveBeenCalledWith(entry);
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('下载中');
    fireEvent.click(button);
    expect(onDownload).toHaveBeenCalledTimes(1);
    const blob = new Blob(['downloaded']);

    await act(async () => {
      pending.resolve({ ok: true, value: blob });
      await pending.promise;
    });

    expect(browser.downloadBlob).toHaveBeenCalledTimes(1);
    expect(browser.downloadBlob).toHaveBeenCalledWith(blob, 'report.final.pdf');
    expect(button).toBeEnabled();
    expect(button).toHaveTextContent('下载');
  });

  it('reports a download failure to the parent and never downloads a blob', async () => {
    const user = userEvent.setup();
    const entry = fileEntry();
    const error = new RoomCrateError({ kind: 'network', message: 'offline' });
    const onDownload = vi
      .fn()
      .mockResolvedValue({ ok: false, error } satisfies OperationResult<Blob>);
    const { browser, onNotice } = setup(entry, { onDownload });

    await user.click(screen.getByRole('button', { name: '下载 report.pdf' }));
    await waitFor(() =>
      expect(onNotice).toHaveBeenCalledWith('网络异常，请检查连接后手动重试'),
    );

    expect(browser.downloadBlob).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '下载 report.pdf' })).toBeEnabled();
  });

  it('disables the download button when the parent disables file actions', async () => {
    const user = userEvent.setup();
    const entry = fileEntry();
    const { onDownload } = setup(entry, { disabled: true });

    const button = screen.getByRole('button', { name: '下载 report.pdf' });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(onDownload).not.toHaveBeenCalled();
  });
});
