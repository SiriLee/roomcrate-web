import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { buildPreviewUrl, readRuntimeConfig } from '../../app-config';
import { RoomCrateError } from '../../api/errors';
import type { RoomApi } from '../../api/room-api';
import type {
  Entry,
  FileEntry,
  RoomSnapshot,
  TextEntry,
} from '../../domain/types';
import type { BrowserActions } from '../../platform/browser-actions';
import type { RoomStorage } from '../../platform/room-storage';
import type { AppServices } from '../../services';
import { RoomScreen } from './RoomScreen';

function textEntry(
  id: string,
  seq: number,
  text = `text-${id}`,
  senderLabel: string | null = null,
): TextEntry {
  return {
    id,
    seq,
    kind: 'text',
    createdAt: '2026-12-18T03:05:00Z',
    senderLabel,
    sourceIp: '192.168.1.10',
    text,
  };
}

function fileEntry(
  id: string,
  seq: number,
  overrides: Partial<FileEntry['file']> = {},
  senderLabel: string | null = null,
): FileEntry {
  return {
    id,
    seq,
    kind: 'file',
    createdAt: '2026-12-18T03:06:00Z',
    senderLabel,
    sourceIp: '192.168.1.109',
    file: {
      name: 'report.pdf',
      size: 1536,
      mime: 'application/pdf',
      previewable: false,
      url: `/api/v1/files/${id}`,
      ...overrides,
    },
  };
}

function snapshotWith(entries: Entry[]): RoomSnapshot {
  return {
    room: {
      createdAt: '2026-12-18T03:00:00Z',
      expiresAt: '2026-12-19T03:00:00Z',
    },
    entries,
  };
}

function apiError(
  code: string,
  status: number,
  retryAfterSeconds: number | null = null,
): RoomCrateError {
  return new RoomCrateError({
    kind: 'api',
    status,
    code,
    message: `server-${code}`,
    retryAfterSeconds,
  });
}

function setup(
  initialSnapshot: RoomSnapshot,
  options: {
    hostToken?: string | null;
    copyResult?: boolean;
    snapshotMocks?: unknown;
  } = {},
) {
  const api = {
    createRoom: vi.fn(),
    getSnapshot: vi.fn(),
    sendText: vi.fn(),
    uploadFile: vi.fn(),
    deleteEntry: vi.fn(),
    closeRoom: vi.fn(),
    downloadFile: vi.fn(),
  } as unknown as RoomApi & {
    [K in keyof RoomApi]: ReturnType<typeof vi.fn>;
  };
  const storage: RoomStorage = {
    listRooms: vi.fn(() => []),
    findByCode: vi.fn(() => null),
    saveRoom: vi.fn(() => true),
    removeRoom: vi.fn(() => true),
    getSenderLabel: vi.fn(() => ''),
    setSenderLabel: vi.fn(() => true),
  };
  const browser = {
    copyText: vi.fn().mockResolvedValue(options.copyResult ?? true),
    downloadBlob: vi.fn(),
  } as BrowserActions & {
    [K in keyof BrowserActions]: ReturnType<typeof vi.fn>;
  };
  const services: AppServices = {
    api,
    storage,
    browser,
    config: readRuntimeConfig(''),
  };
  const onLeaveLocal = vi.fn();
  const onClosed = vi.fn();
  const utils = render(
    <RoomScreen
      inviteCode="K7Q2M9"
      hostToken={options.hostToken ?? null}
      initialSnapshot={initialSnapshot}
      notice={null}
      services={services}
      onLeaveLocal={onLeaveLocal}
      onClosed={onClosed}
    />,
  );
  return {
    api,
    storage,
    browser,
    services,
    onLeaveLocal,
    onClosed,
    ...utils,
  };
}

describe('RoomScreen manual refresh', () => {
  it('renders the initial snapshot without requesting and shows the copy fallback on clipboard failure', async () => {
    const user = userEvent.setup();
    const { api, browser } = setup(snapshotWith([textEntry('e_one', 1)]), {
      copyResult: false,
    });

    expect(api.getSnapshot).not.toHaveBeenCalled();
    expect(screen.getByText('K7Q2M9')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '复制邀请码' }));
    expect(browser.copyText).toHaveBeenCalledWith('K7Q2M9');
    expect(screen.getByText('K7Q2M9')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('手动选择');
    expect(screen.getByRole('status')).not.toHaveTextContent('已复制');
    expect(api.getSnapshot).not.toHaveBeenCalled();
  });

  it('replaces the list with the server snapshot on a single manual refresh', async () => {
    const user = userEvent.setup();
    let resolve!: (value: RoomSnapshot) => void;
    const pending = new Promise<RoomSnapshot>((res) => {
      resolve = res;
    });
    const { api } = setup(
      snapshotWith([textEntry('e_old', 1, 'old item')]),
    );
    api.getSnapshot.mockReturnValueOnce(pending);

    await user.click(screen.getByRole('button', { name: '刷新' }));
    expect(api.getSnapshot).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '刷新' })).toBeDisabled();
    expect(screen.getByText('old item')).toBeInTheDocument();

    await act(async () => {
      resolve(
        snapshotWith([
          textEntry('e_new_two', 2, 'fresh two'),
          textEntry('e_new_one', 1, 'fresh one'),
        ]),
      );
      await pending;
    });

    expect(await screen.findByText('fresh one')).toBeInTheDocument();
    expect(screen.getByText('fresh two')).toBeInTheDocument();
    expect(screen.queryByText('old item')).toBeNull();
    expect(screen.getByRole('button', { name: '刷新' })).toBeEnabled();
    expect(api.getSnapshot).toHaveBeenCalledTimes(1);
  });

  it('makes no automatic requests over time', () => {
    vi.useFakeTimers();
    try {
      const { api } = setup(snapshotWith([textEntry('e_one', 1)]));
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(api.getSnapshot).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps old entries on network refresh failure and clears the error after a manual retry', async () => {
    const user = userEvent.setup();
    const { api } = setup(snapshotWith([textEntry('e_old', 1, 'old item')]));
    api.getSnapshot.mockRejectedValueOnce(
      new RoomCrateError({ kind: 'network', message: 'offline' }),
    );

    await user.click(screen.getByRole('button', { name: '刷新' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/网络异常/);
    expect(screen.getByText('old item')).toBeInTheDocument();
    expect(api.getSnapshot).toHaveBeenCalledTimes(1);

    api.getSnapshot.mockResolvedValueOnce(
      snapshotWith([textEntry('e_new', 2, 'fresh item')]),
    );
    await user.click(screen.getByRole('button', { name: '刷新' }));

    expect(await screen.findByText('fresh item')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('old item')).toBeNull();
  });

  it('shows the unified unavailable message and disables refresh while retaining old entries', async () => {
    const user = userEvent.setup();
    const { api } = setup(snapshotWith([textEntry('e_old', 1, 'old item')]));
    api.getSnapshot.mockRejectedValueOnce(
      apiError('room_not_found', 404),
    );

    await user.click(screen.getByRole('button', { name: '刷新' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '房间不存在或已关闭，请确认邀请码',
    );
    expect(screen.getByText('old item')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新' })).toBeDisabled();
  });

  it('leaves locally through the callback without making a server request', async () => {
    const user = userEvent.setup();
    const { api, onLeaveLocal } = setup(
      snapshotWith([textEntry('e_one', 1)]),
    );

    await user.click(screen.getByRole('button', { name: /离开/ }));

    expect(onLeaveLocal).toHaveBeenCalledTimes(1);
    expect(api.getSnapshot).not.toHaveBeenCalled();
    expect(api.createRoom).not.toHaveBeenCalled();
  });
});

describe('RoomScreen safe entry rendering', () => {
  it('renders plain text with preserved whitespace and treats markup-like content as text', () => {
    const { container } = setup(
      snapshotWith([
        fileEntry(
          'e_file',
          2,
          { name: '<svg onload=alert(1)>.txt', size: 1536 },
          'Bob',
        ),
        textEntry(
          'e_text',
          1,
          'line one\n  <img src=x onerror=alert(1)>',
          null,
        ),
      ]),
      { hostToken: 'host-token' },
    );

    const textElement = screen.getByText((_, element) => {
      return (
        element?.tagName === 'P' &&
        element.textContent === 'line one\n  <img src=x onerror=alert(1)>'
      );
    });
    expect(textElement).toHaveStyle({
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
    });
    expect(container.querySelector('img, svg, iframe, object, embed')).toBeNull();
    expect(screen.getByText('<svg onload=alert(1)>.txt')).toBeInTheDocument();
    expect(screen.queryByText('展示标识：null')).toBeNull();
    expect(screen.queryByText(/已验证/)).toBeNull();

    expect(screen.getByText('192.168.1.10')).toBeInTheDocument();
    expect(screen.getByText('192.168.1.109')).toBeInTheDocument();
    expect(screen.getByText('1.5 KiB')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    const times = container.querySelectorAll('time');
    expect(times).toHaveLength(2);
    expect([...times].every((time) => time.getAttribute('dateTime') !== null)).toBe(true);
    expect([...times].every((time) => (time.textContent ?? '').length > 0)).toBe(true);
  });
});

describe('RoomScreen text sending integration', () => {
  it('sends raw text with the normalized local label, then clears input and shows the returned entry', async () => {
    const user = userEvent.setup();
    const { api, storage } = setup(
      snapshotWith([textEntry('e_old', 1, 'old')]),
    );
    vi.mocked(storage.getSenderLabel).mockReturnValue('  Alice  ');
    const raw = '  line one\n    line two  ';
    const sent = textEntry('e_sent', 2, raw);
    api.sendText.mockResolvedValue(sent);
    const textarea = screen.getByLabelText('文本内容');

    fireEvent.change(textarea, { target: { value: raw } });
    await user.click(screen.getByRole('button', { name: '发送' }));

    expect(api.sendText).toHaveBeenCalledWith('K7Q2M9', raw, 'Alice');
    await waitFor(() => expect(textarea).toHaveValue(''));
    expect(
      screen.getByText((_, element) => {
        return element?.tagName === 'P' && element.textContent === raw;
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps input and shows no optimistic entry on 413/429/507 failures, then succeeds on manual retry', async () => {
    const user = userEvent.setup();
    const { api } = setup(snapshotWith([textEntry('e_old', 1)]));
    const errors = [
      apiError('content_too_large', 413),
      apiError('rate_limited', 429, 7),
      apiError('storage_exceeded', 507),
    ];
    api.sendText
      .mockRejectedValueOnce(errors[0])
      .mockRejectedValueOnce(errors[1])
      .mockRejectedValueOnce(errors[2])
      .mockResolvedValueOnce(textEntry('e_sent', 2, 'eventual success'));
    const textarea = screen.getByLabelText('文本内容');
    const sendButton = screen.getByRole('button', { name: '发送' });
    fireEvent.change(textarea, { target: { value: 'eventual success' } });

    for (const error of errors) {
      await user.click(sendButton);
      expect(await screen.findByRole('alert')).toHaveTextContent(error.message);
      expect(textarea).toHaveValue('eventual success');
      expect(screen.getByRole('list', { name: '房间条目' }).children).toHaveLength(1);
    }
    expect(api.sendText).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('list', { name: '房间条目' }).children).toHaveLength(1);

    await user.click(sendButton);

    expect(await screen.findByText('eventual success')).toBeInTheDocument();
    expect(api.sendText).toHaveBeenCalledTimes(4);
    expect(textarea).toHaveValue('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('disables the composer and keeps failed text when sending returns room_not_found', async () => {
    const user = userEvent.setup();
    const { api } = setup(snapshotWith([textEntry('e_old', 1, 'old')]));
    api.sendText.mockRejectedValue(apiError('room_not_found', 404));
    const textarea = screen.getByLabelText('文本内容');
    const sendButton = screen.getByRole('button', { name: '发送' });
    fireEvent.change(textarea, { target: { value: 'keep after close' } });

    await user.click(sendButton);

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((element) => element.textContent === '房间不存在或已关闭，请确认邀请码')).toBe(true);
    expect(textarea).toHaveValue('keep after close');
    expect(textarea).toBeDisabled();
    expect(sendButton).toBeDisabled();
    expect(screen.getByText('old')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: '房间条目' }).children).toHaveLength(1);
    expect(api.sendText).toHaveBeenCalledTimes(1);
  });
});

describe('RoomScreen file upload integration', () => {
  it('uploads selected files sequentially with the normalized local label and commits them after the batch', async () => {
    const user = userEvent.setup();
    const { api, storage } = setup(
      snapshotWith([textEntry('e_old', 1, 'old')]),
    );
    vi.mocked(storage.getSenderLabel).mockReturnValue('  Alice  ');
    const first = fileEntry(
      'e_upload_one',
      2,
      { name: 'one.txt', mime: 'text/plain', previewable: false },
      'Alice',
    );
    const second = fileEntry(
      'e_upload_two',
      3,
      { name: 'two.txt', mime: 'text/plain', previewable: false },
      'Alice',
    );
    api.uploadFile
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);
    const firstFile = new File(['one'], 'one.txt', { type: 'text/plain' });
    const secondFile = new File(['two'], 'two.txt', { type: 'text/plain' });

    await user.upload(screen.getByLabelText('选择文件上传'), [
      firstFile,
      secondFile,
    ]);

    expect(await screen.findByText('one.txt')).toBeInTheDocument();
    expect(await screen.findByText('two.txt')).toBeInTheDocument();
    expect(api.uploadFile).toHaveBeenNthCalledWith(
      1,
      'K7Q2M9',
      firstFile,
      'Alice',
    );
    expect(api.uploadFile).toHaveBeenNthCalledWith(
      2,
      'K7Q2M9',
      secondFile,
      'Alice',
    );
    expect(api.uploadFile).toHaveBeenCalledTimes(2);
    expect(screen.getByText('old')).toBeInTheDocument();
    expect(screen.getByLabelText('选择文件上传')).toBeEnabled();
  });

  it('keeps the failed file and disables upload controls when the room becomes unavailable', async () => {
    const user = userEvent.setup();
    const { api } = setup(snapshotWith([textEntry('e_old', 1, 'old')]));
    api.uploadFile.mockRejectedValue(apiError('room_not_found', 404));
    const failedFile = new File(['payload'], 'retained.bin');

    await user.upload(screen.getByLabelText('选择文件上传'), failedFile);

    expect(await screen.findByText('上传失败')).toBeInTheDocument();
    expect(screen.getByText('retained.bin')).toBeInTheDocument();
    expect(screen.getByLabelText('选择文件上传')).toBeDisabled();
    expect(screen.getByRole('button', { name: '重试失败文件' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      '房间不存在或已关闭，请确认邀请码',
    );
    expect(api.uploadFile).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('list', { name: '房间条目' }).children).toHaveLength(1);
  });
});

describe('RoomScreen bitmap preview and controlled download', () => {
  it('builds the image preview URL with exactly one code and does not fetch it through RoomApi', () => {
    const previewable = fileEntry('e_preview', 1, {
      name: 'photo.png',
      size: 2048,
      mime: 'image/png',
      previewable: true,
    });
    const { api, services } = setup(snapshotWith([previewable]));

    const image = screen.getByRole('img', { name: 'photo.png' });
    const expectedUrl = buildPreviewUrl(
      services.config,
      'K7Q2M9',
      previewable.file.url,
    );
    expect(image).toHaveAttribute('src', expectedUrl);
    expect(new URL(expectedUrl).searchParams.getAll('code')).toEqual(['K7Q2M9']);
    expect(api.downloadFile).not.toHaveBeenCalled();
    expect(api.getSnapshot).not.toHaveBeenCalled();
  });

  it('renders no active content for a previewable-flagged SVG and still shows its metadata', () => {
    const svg = fileEntry(
      'e_svg',
      1,
      {
        name: 'vector.svg',
        mime: 'image/svg+xml',
        previewable: true,
      },
      null,
    );
    const { container } = setup(snapshotWith([svg]));

    expect(container.querySelector('img, svg, iframe, object, embed')).toBeNull();
    expect(screen.getByText('vector.svg')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下载 vector.svg' })).toBeEnabled();
  });

  it('downloads through RoomApi with inviteCode then hands the blob to the browser adapter', async () => {
    const user = userEvent.setup();
    const entry = fileEntry('e_file', 1, { name: 'report.pdf' });
    const { api, browser } = setup(snapshotWith([entry]));
    const blob = new Blob(['file bytes']);
    api.downloadFile.mockResolvedValue(blob);

    await user.click(screen.getByRole('button', { name: '下载 report.pdf' }));

    expect(api.downloadFile).toHaveBeenCalledWith('K7Q2M9', entry.file);
    await waitFor(() =>
      expect(browser.downloadBlob).toHaveBeenCalledWith(blob, 'report.pdf'),
    );
    expect(api.downloadFile).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '下载 report.pdf' })).toBeEnabled();
  });

  it('keeps the entry and offers manual retry after a network download failure', async () => {
    const user = userEvent.setup();
    const entry = fileEntry('e_file', 1, { name: 'report.pdf' });
    const { api, browser } = setup(snapshotWith([entry]));
    api.downloadFile.mockRejectedValue(
      new RoomCrateError({ kind: 'network', message: 'offline' }),
    );

    await user.click(screen.getByRole('button', { name: '下载 report.pdf' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/网络异常/);
    expect(screen.getByText('report.pdf')).toBeInTheDocument();
    expect(browser.downloadBlob).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '下载 report.pdf' })).toBeEnabled();
    expect(api.downloadFile).toHaveBeenCalledTimes(1);

    const retryBlob = new Blob(['retried file bytes']);
    api.downloadFile.mockResolvedValueOnce(retryBlob);
    await user.click(screen.getByRole('button', { name: '下载 report.pdf' }));

    await waitFor(() =>
      expect(browser.downloadBlob).toHaveBeenCalledWith(retryBlob, 'report.pdf'),
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(api.downloadFile).toHaveBeenCalledTimes(2);
  });

  it('removes the file and keeps the parent notice visible when download returns entry_not_found', async () => {
    const user = userEvent.setup();
    const entry = fileEntry('e_file', 1, { name: 'report.pdf' });
    const { api, browser } = setup(snapshotWith([entry]));
    api.downloadFile.mockRejectedValue(apiError('entry_not_found', 404));

    await user.click(screen.getByRole('button', { name: '下载 report.pdf' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('server-entry_not_found');
    expect(screen.queryByText('report.pdf')).toBeNull();
    expect(screen.getByRole('list', { name: '房间条目' }).children).toHaveLength(0);
    expect(browser.downloadBlob).not.toHaveBeenCalled();
    expect(api.downloadFile).toHaveBeenCalledTimes(1);
  });

  it('disables preview downloads and other room actions when download returns room_not_found', async () => {
    const user = userEvent.setup();
    const entry = fileEntry('e_file', 1, { name: 'report.pdf' });
    const { api, browser } = setup(snapshotWith([entry]));
    api.downloadFile.mockRejectedValue(apiError('room_not_found', 404));

    await user.click(screen.getByRole('button', { name: '下载 report.pdf' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '房间不存在或已关闭，请确认邀请码',
    );
    expect(screen.getByText('report.pdf')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下载 report.pdf' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '刷新' })).toBeDisabled();
    expect(screen.getByLabelText('选择文件上传')).toBeDisabled();
    expect(screen.getByLabelText('文本内容')).toBeDisabled();
    expect(browser.downloadBlob).not.toHaveBeenCalled();
  });

  it('shows the preview image again after a successful refresh replaces the failed entry with the same id', async () => {
    const user = userEvent.setup();
    const previewable = fileEntry('e_preview', 1, {
      name: 'photo.png',
      size: 2048,
      mime: 'image/png',
      previewable: true,
    });
    const { api } = setup(snapshotWith([previewable]));

    fireEvent.error(screen.getByRole('img', { name: 'photo.png' }));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/图片预览加载失败/)).toBeInTheDocument();

    api.getSnapshot.mockResolvedValueOnce(
      snapshotWith([
        fileEntry(
          'e_preview',
          1,
          {
            name: 'photo.png',
            size: 2048,
            mime: 'image/png',
            previewable: true,
          },
          null,
        ),
      ]),
    );
    await user.click(screen.getByRole('button', { name: '刷新' }));

    expect(await screen.findByRole('img', { name: 'photo.png' })).toBeInTheDocument();
    expect(screen.queryByText(/图片预览加载失败/)).toBeNull();
    expect(api.getSnapshot).toHaveBeenCalledTimes(1);
  });
});
