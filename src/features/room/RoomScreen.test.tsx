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

  it('keeps the latest invite-copy result when earlier clipboard attempts resolve out of order', async () => {
    const user = userEvent.setup();
    const { browser } = setup(snapshotWith([textEntry('e_one', 1)]));
    let resolveFirst!: (copied: boolean) => void;
    let resolveSecond!: (copied: boolean) => void;
    browser.copyText
      .mockReset()
      .mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          resolveSecond = resolve;
        }),
      );

    const copyButton = screen.getByRole('button', { name: '复制邀请码' });
    await user.click(copyButton);
    await user.click(copyButton);
    await act(async () => {
      resolveSecond(true);
      await Promise.resolve();
    });
    expect(screen.getByRole('status')).toHaveTextContent('已复制邀请码');

    await act(async () => {
      resolveFirst(false);
      await Promise.resolve();
    });
    expect(screen.getByRole('status')).toHaveTextContent('已复制邀请码');
    expect(screen.getByRole('status')).not.toHaveTextContent('手动选择');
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

    expect(screen.queryByText('192.168.1.10')).toBeNull();
    expect(screen.getByText(/^设备 /)).toBeInTheDocument();
    expect(screen.getByText('1.5 KiB')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    const times = container.querySelectorAll('.more time');
    expect(times).toHaveLength(2);
    for (const time of times) {
      expect(time.textContent).toMatch(/^\d{2}:\d{2}$/);
    }
    fireEvent.contextMenu(textElement);
    expect(screen.getByText('192.168.1.10')).toBeInTheDocument();
    expect(container.querySelector('.message-details time')).toHaveAttribute('dateTime');
  });
});

describe('RoomScreen text sending integration', () => {
  it('only marks locally sent IDs, even after refreshing identical names and addresses', async () => {
    const user = userEvent.setup();
    const other = textEntry('other', 1, 'other message', 'Alice');
    const mine = textEntry('mine', 2, 'my message', 'Alice');
    const { api, storage } = setup(snapshotWith([other]), { hostToken: 'host-token' });
    vi.mocked(storage.getSenderLabel).mockReturnValue('Alice');
    api.sendText.mockResolvedValue(mine);
    api.getSnapshot.mockResolvedValue(snapshotWith([other, mine]));
    await user.type(screen.getByLabelText('文本内容'), 'my message{Enter}');
    await user.click(screen.getByRole('button', { name: '刷新' }));
    expect(api.sendText).toHaveBeenCalledWith('K7Q2M9', 'my message', 'Alice');
    const badge = screen.getByRole('img', { name: '本机房主' });
    expect(badge.closest('li')).toHaveTextContent('my message');
    expect(badge.closest('li')).toHaveTextContent('🐈');
  });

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
    const expectedMessages = [
      '内容超过大小限制',
      '请 7 秒后重试',
      '存储空间不足，请稍后重试',
    ];
    api.sendText
      .mockRejectedValueOnce(errors[0])
      .mockRejectedValueOnce(errors[1])
      .mockRejectedValueOnce(errors[2])
      .mockResolvedValueOnce(textEntry('e_sent', 2, 'eventual success'));
    const textarea = screen.getByLabelText('文本内容');
    const sendButton = screen.getByRole('button', { name: '发送' });
    fireEvent.change(textarea, { target: { value: 'eventual success' } });

    for (const index of errors.keys()) {
      await user.click(sendButton);
      expect(await screen.findByRole('alert')).toHaveTextContent(
        expectedMessages[index],
      );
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
  function pasteFiles(
    target: HTMLElement,
    files: File[],
    text: string | null = null,
  ): boolean {
    const clipboardData = {
      items: [
        ...(text === null
          ? []
          : [{ kind: 'string', type: 'text/plain', getAsFile: () => null }]),
        ...files.map((file) => ({
          kind: 'file',
          type: file.type,
          getAsFile: () => file,
        })),
      ],
      files,
    } as unknown as DataTransfer;
    return fireEvent.paste(target, { clipboardData });
  }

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

  it('uploads pasted files directly through the existing queue without touching typed text', async () => {
    const { api, storage } = setup(
      snapshotWith([textEntry('e_old', 1, 'old')]),
    );
    vi.mocked(storage.getSenderLabel).mockReturnValue('  Alice  ');
    const screenshot = new File(['image'], 'clipboard.png', { type: 'image/png' });
    const notes = new File(['notes'], 'notes.pdf', { type: 'application/pdf' });
    api.uploadFile
      .mockResolvedValueOnce(
        fileEntry(
          'e_pasted_one',
          2,
          {
            name: 'clipboard.png',
            mime: 'image/png',
            previewable: true,
            size: screenshot.size,
          },
          'Alice',
        ),
      )
      .mockResolvedValueOnce(
        fileEntry(
          'e_pasted_two',
          3,
          {
            name: 'notes.pdf',
            mime: 'application/pdf',
            previewable: false,
            size: notes.size,
          },
          'Alice',
        ),
      );
    const textarea = screen.getByLabelText('文本内容');
    fireEvent.change(textarea, { target: { value: 'draft' } });

    const notPrevented = pasteFiles(
      textarea,
      [screenshot, notes],
      'ignored clipboard text',
    );

    expect(notPrevented).toBe(false);
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalledTimes(2));
    expect(api.uploadFile).toHaveBeenNthCalledWith(
      1,
      'K7Q2M9',
      screenshot,
      'Alice',
    );
    expect(api.uploadFile).toHaveBeenNthCalledWith(
      2,
      'K7Q2M9',
      notes,
      'Alice',
    );
    await waitFor(() =>
      expect(
        screen.getByRole('list', { name: '房间条目' }).children,
      ).toHaveLength(3),
    );
    expect(textarea).toHaveValue('draft');
    expect(api.sendText).not.toHaveBeenCalled();
    expect(screen.getByLabelText('选择文件上传')).toBeEnabled();
  });

  it('ignores pasted files while an upload batch is running, then accepts them once idle', async () => {
    const user = userEvent.setup();
    const { api } = setup(snapshotWith([textEntry('e_old', 1, 'old')]));
    let resolveFirst!: (value: FileEntry) => void;
    const firstEntry = fileEntry('e_first', 2, {
      name: 'chosen.txt',
      mime: 'text/plain',
      previewable: false,
    });
    api.uploadFile.mockReturnValueOnce(
      new Promise<FileEntry>((resolve) => {
        resolveFirst = resolve;
      }),
    );
    const chosen = new File(['one'], 'chosen.txt', { type: 'text/plain' });
    const pasted = new File(['two'], 'pasted.txt', { type: 'text/plain' });

    await user.upload(screen.getByLabelText('选择文件上传'), chosen);
    const textarea = screen.getByLabelText('文本内容');
    fireEvent.change(textarea, { target: { value: 'draft' } });
    expect(screen.getByLabelText('选择文件上传')).toBeDisabled();

    const notPrevented = pasteFiles(textarea, [pasted], 'ignored text');

    expect(notPrevented).toBe(false);
    expect(api.uploadFile).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('pasted.txt')).toBeNull();
    expect(textarea).toHaveValue('draft');

    api.uploadFile.mockResolvedValueOnce(
      fileEntry('e_second', 3, {
        name: 'pasted.txt',
        mime: 'text/plain',
        previewable: false,
      }),
    );
    await act(async () => {
      resolveFirst(firstEntry);
    });
    await waitFor(() =>
      expect(screen.getByLabelText('选择文件上传')).toBeEnabled(),
    );

    expect(pasteFiles(textarea, [pasted])).toBe(false);

    await waitFor(() => expect(api.uploadFile).toHaveBeenCalledTimes(2));
    expect(api.uploadFile).toHaveBeenNthCalledWith(2, 'K7Q2M9', pasted, null);
    await waitFor(() =>
      expect(
        screen.getByRole('list', { name: '房间条目' }).children,
      ).toHaveLength(3),
    );
    expect(textarea).toHaveValue('draft');
  });

  it('retains a failed pasted file and resends it from the existing retry control', async () => {
    const user = userEvent.setup();
    const { api } = setup(snapshotWith([textEntry('e_old', 1, 'old')]));
    const failed = new File(['payload'], 'failed-paste.bin', {
      type: 'application/octet-stream',
    });
    api.uploadFile
      .mockRejectedValueOnce(
        new RoomCrateError({ kind: 'network', message: 'offline' }),
      )
      .mockResolvedValueOnce(
        fileEntry('e_retried', 2, {
          name: 'failed-paste.bin',
          mime: 'application/octet-stream',
          previewable: false,
        }),
      );
    const textarea = screen.getByLabelText('文本内容');

    pasteFiles(textarea, [failed]);

    expect(await screen.findByText('上传失败')).toBeInTheDocument();
    expect(screen.getByText('failed-paste.bin')).toBeInTheDocument();
    expect(api.uploadFile).toHaveBeenCalledExactlyOnceWith(
      'K7Q2M9',
      failed,
      null,
    );

    await user.click(screen.getByRole('button', { name: '重试失败文件' }));

    await waitFor(() => expect(api.uploadFile).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('上传失败')).toBeNull());
    expect(
      screen.getByRole('list', { name: '房间条目' }).children,
    ).toHaveLength(2);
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

    expect(await screen.findByRole('alert')).toHaveTextContent('条目不存在或已删除');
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

describe('RoomScreen creator management and deletion', () => {
  it('hides all host-only controls from an ordinary member', () => {
    const { api } = setup(snapshotWith([textEntry('e_one', 1)]));

    expect(screen.queryByRole('button', { name: '消息管理' })).toBeNull();
    expect(screen.queryByRole('button', { name: '关闭房间' })).toBeNull();
    expect(screen.queryByRole('button', { name: '删除条目' })).toBeNull();
    expect(api.deleteEntry).not.toHaveBeenCalled();
    expect(api.closeRoom).not.toHaveBeenCalled();
  });

  it('separates the first eight names even when their preferred tones collide', () => {
    const names = ['A', 'I', 'Q', 'Y', 'a', 'i', 'q', 'y', 'A'];
    const { container } = setup(snapshotWith(names.map((name, i) =>
      textEntry(String(i), i + 1, 'hello', name),
    )));
    const tones = Array.from(container.querySelectorAll('.sender'), el => el.getAttribute('data-tone'));
    expect(new Set(tones.slice(0, 8)).size).toBe(8);
    expect(tones[8]).toBe(tones[0]);
  });

  it('only offers deletion for the selected message and dismisses with Escape', async () => {
    const user = userEvent.setup();
    const { api } = setup(
      snapshotWith([textEntry('e_one', 1), fileEntry('e_file', 2)]),
      { hostToken: 'host-token' },
    );

    const actions = screen.getAllByRole('button', { name: '消息管理' });
    expect(actions).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '删除条目' })).toBeNull();
    await user.click(actions[1]);
    expect(screen.getAllByRole('button', { name: '删除条目' })).toHaveLength(1);
    await user.keyboard('{Escape}');
    expect(actions[1]).toHaveFocus();
    expect(screen.queryByRole('button', { name: '删除条目' })).toBeNull();
    expect(screen.getByRole('button', { name: '关闭房间' })).toBeInTheDocument();
    expect(api.deleteEntry).not.toHaveBeenCalled();
  });

  it('requires confirmation to delete, supports cancel, and prevents duplicate requests while pending', async () => {
    const user = userEvent.setup();
    const { api } = setup(
      snapshotWith([
        textEntry('e_delete', 1, 'delete me'),
        textEntry('e_keep', 2, 'keep me'),
      ]),
      { hostToken: 'host-token' },
    );
    let resolveDelete!: () => void;
    const pendingDelete = new Promise<void>((resolve) => {
      resolveDelete = resolve;
    });
    api.deleteEntry.mockReturnValueOnce(pendingDelete);
    const first = screen.getAllByRole('button', { name: '消息管理' })[0];

    await user.click(first);
    await user.click(screen.getByRole('button', { name: '删除条目' }));
    expect(api.deleteEntry).not.toHaveBeenCalled();
    expect(
      screen.getByRole('alertdialog', { name: '确认删除条目' }),
    ).toHaveTextContent('删除后不可恢复');
    await user.click(screen.getByRole('button', { name: '取消删除' }));
    expect(api.deleteEntry).not.toHaveBeenCalled();
    expect(screen.getByText('delete me')).toBeInTheDocument();

    await user.click(first);
    await user.click(screen.getByRole('button', { name: '删除条目' }));
    const confirmButton = screen.getByRole('button', { name: '确认删除' });
    await user.click(confirmButton);
    expect(api.deleteEntry).toHaveBeenCalledWith('host-token', 'e_delete');
    expect(api.deleteEntry).toHaveBeenCalledTimes(1);
    expect(confirmButton).toBeDisabled();
    fireEvent.click(confirmButton);
    expect(api.deleteEntry).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveDelete();
      await pendingDelete;
    });
    await waitFor(() => expect(screen.queryByText('delete me')).toBeNull());
    expect(screen.getByText('keep me')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.deleteEntry).toHaveBeenCalledTimes(1);
  });

  it('keeps the entry and confirmation on network deletion failure, then retries manually', async () => {
    const user = userEvent.setup();
    const { api } = setup(
      snapshotWith([textEntry('e_delete', 1, 'delete me')]),
      { hostToken: 'host-token' },
    );
    api.deleteEntry
      .mockRejectedValueOnce(
        new RoomCrateError({ kind: 'network', message: 'offline' }),
      )
      .mockResolvedValueOnce(undefined);
    await user.click(screen.getByRole('button', { name: '消息管理' }));
    await user.click(screen.getByRole('button', { name: '删除条目' }));
    await user.click(screen.getByRole('button', { name: '确认删除' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/网络异常/);
    expect(screen.getByText('delete me')).toBeInTheDocument();
    expect(
      screen.getByRole('alertdialog', { name: '确认删除条目' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认删除' })).toBeEnabled();
    expect(api.deleteEntry).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(screen.queryByText('delete me')).toBeNull());
    expect(api.deleteEntry).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('clears a pending delete failure when deletion is cancelled while keeping close-room access', async () => {
    const user = userEvent.setup();
    const { api } = setup(
      snapshotWith([textEntry('e_delete', 1, 'delete me')]),
      { hostToken: 'host-token' },
    );
    api.deleteEntry.mockRejectedValue(
      new RoomCrateError({ kind: 'network', message: 'offline' }),
    );
    await user.click(screen.getByRole('button', { name: '消息管理' }));
    await user.click(screen.getByRole('button', { name: '删除条目' }));
    await user.click(screen.getByRole('button', { name: '确认删除' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/网络异常/);

    await user.click(screen.getByRole('button', { name: '取消删除' }));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('button', { name: '关闭房间' })).toBeInTheDocument();
    expect(screen.getByText('delete me')).toBeInTheDocument();
  });

  it('removes an already-missing entry and keeps the missing notice after the item unmounts', async () => {
    const user = userEvent.setup();
    const { api } = setup(
      snapshotWith([textEntry('e_missing', 1, 'delete me')]),
      { hostToken: 'host-token' },
    );
    api.deleteEntry.mockRejectedValue(apiError('entry_not_found', 404));
    await user.click(screen.getByRole('button', { name: '消息管理' }));
    await user.click(screen.getByRole('button', { name: '删除条目' }));
    await user.click(screen.getByRole('button', { name: '确认删除' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '条目不存在或已删除',
    );
    expect(screen.queryByText('delete me')).toBeNull();
    expect(screen.getByRole('list', { name: '房间条目' }).children).toHaveLength(0);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('disables all management controls on invalid host token while leaving text and upload usable', async () => {
    const user = userEvent.setup();
    const { api } = setup(
      snapshotWith([textEntry('e_delete', 1, 'delete me')]),
      { hostToken: 'forged-token' },
    );
    api.deleteEntry.mockRejectedValue(apiError('invalid_host_token', 403));
    api.sendText.mockResolvedValue(textEntry('e_new', 2, 'still works'));
    await user.click(screen.getByRole('button', { name: '消息管理' }));
    await user.click(screen.getByRole('button', { name: '删除条目' }));
    await user.click(screen.getByRole('button', { name: '确认删除' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/管理凭证无效/);
    expect(screen.queryByRole('button', { name: '消息管理' })).toBeNull();
    expect(screen.queryByRole('button', { name: '关闭房间' })).toBeNull();
    expect(screen.queryByRole('button', { name: '删除条目' })).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('delete me')).toBeInTheDocument();
    expect(screen.getByLabelText('文本内容')).toBeEnabled();
    expect(screen.getByLabelText('选择文件上传')).toBeEnabled();

    fireEvent.change(screen.getByLabelText('文本内容'), {
      target: { value: 'still works' },
    });
    await user.click(screen.getByRole('button', { name: '发送' }));
    expect(await screen.findByText('still works')).toBeInTheDocument();
    expect(api.sendText).toHaveBeenCalledTimes(1);
  });
});

describe('RoomScreen creator close-room flow', () => {
  it('requires confirmation, allows cancel, and calls onClosed exactly once only after closeRoom succeeds', async () => {
    const user = userEvent.setup();
    const { api, onClosed } = setup(
      snapshotWith([textEntry('e_one', 1, 'still here')]),
      { hostToken: 'host-token' },
    );
    api.closeRoom.mockResolvedValue(undefined);

    await user.click(screen.getByRole('button', { name: '关闭房间' }));
    expect(api.closeRoom).not.toHaveBeenCalled();
    expect(
      screen.getByRole('alertdialog', { name: '确认关闭房间' }),
    ).toHaveTextContent('关闭后房间和全部内容立即销毁，不可恢复');
    await user.click(screen.getByRole('button', { name: '取消关闭' }));
    expect(api.closeRoom).not.toHaveBeenCalled();
    expect(onClosed).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '关闭房间' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '关闭房间' }));
    await user.click(screen.getByRole('button', { name: '确认关闭房间' }));

    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    expect(api.closeRoom).toHaveBeenCalledWith('host-token');
    expect(api.closeRoom).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('button', { name: '消息管理' })).toBeNull();
    expect(screen.queryByRole('button', { name: '关闭房间' })).toBeNull();
    expect(screen.getByLabelText('文本内容')).toBeDisabled();
  });

  it('keeps the room open on network close failure and calls onClosed on manual retry success', async () => {
    const user = userEvent.setup();
    const { api, onClosed } = setup(
      snapshotWith([textEntry('e_one', 1, 'still here')]),
      { hostToken: 'host-token' },
    );
    api.closeRoom
      .mockRejectedValueOnce(
        new RoomCrateError({ kind: 'network', message: 'offline' }),
      )
      .mockResolvedValueOnce(undefined);

    await user.click(screen.getByRole('button', { name: '关闭房间' }));
    await user.click(screen.getByRole('button', { name: '确认关闭房间' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/网络异常/);
    expect(onClosed).not.toHaveBeenCalled();
    expect(screen.getByText('still here')).toBeInTheDocument();
    expect(
      screen.getByRole('alertdialog', { name: '确认关闭房间' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认关闭房间' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: '确认关闭房间' }));
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    expect(api.closeRoom).toHaveBeenCalledTimes(2);
  });

  it('disables management only for invalid host token on close and never calls onClosed', async () => {
    const user = userEvent.setup();
    const { api, onClosed } = setup(
      snapshotWith([textEntry('e_one', 1, 'still here')]),
      { hostToken: 'forged-token' },
    );
    api.closeRoom.mockRejectedValue(apiError('invalid_host_token', 403));

    await user.click(screen.getByRole('button', { name: '关闭房间' }));
    await user.click(screen.getByRole('button', { name: '确认关闭房间' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/管理凭证无效/);
    expect(onClosed).not.toHaveBeenCalled();
    expect(screen.getByText('still here')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '消息管理' })).toBeNull();
    expect(screen.queryByRole('button', { name: '关闭房间' })).toBeNull();
    expect(screen.getByLabelText('文本内容')).toBeEnabled();
    expect(screen.getByLabelText('选择文件上传')).toBeEnabled();
    expect(api.closeRoom).toHaveBeenCalledTimes(1);
  });
});
