import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, type Mock } from 'vitest';

import { RoomCrateError } from '../../api/errors';
import type { RoomApi } from '../../api/room-api';
import type {
  CreatedRoom,
  RoomSnapshot,
} from '../../domain/types';
import type { BrowserActions } from '../../platform/browser-actions';
import type {
  RoomStorage,
  SavedRoom,
} from '../../platform/room-storage';
import { EntryScreen, type OpenedRoom } from './EntryScreen';

const createdRoom: CreatedRoom = {
  inviteCode: 'K7Q2M9',
  hostToken: 'host-token-sensitive',
  createdAt: '2026-12-18T03:00:00Z',
  expiresAt: '2026-12-19T03:00:00Z',
};

const snapshot: RoomSnapshot = {
  room: {
    createdAt: createdRoom.createdAt,
    expiresAt: createdRoom.expiresAt,
  },
  entries: [
    {
      id: 'e_one',
      seq: 1,
      kind: 'text',
      createdAt: '2026-12-18T03:05:00Z',
      senderLabel: null,
      sourceIp: '192.168.1.10',
      text: 'hello',
    },
  ],
};

function apiError(
  code: string,
  status: number,
  message: string,
  retryAfterSeconds: number | null = null,
  kind: 'api' | 'network' = 'api',
): RoomCrateError {
  return new RoomCrateError({
    kind,
    status: kind === 'api' ? status : null,
    code: kind === 'api' ? code : null,
    message,
    retryAfterSeconds,
  });
}

function createMemoryStorage(
  initialRooms: SavedRoom[] = [],
  initialLabel = '',
) {
  let rooms = [...initialRooms];
  let label = initialLabel;
  type MockedStorage = RoomStorage & { [K in keyof RoomStorage]: Mock };
  const storage = {
    listRooms: vi.fn(() => rooms.map((room) => ({ ...room }))),
    findByCode: vi.fn(
      (inviteCode) =>
        rooms.find((room) => room.inviteCode === inviteCode) ?? null,
    ),
    saveRoom: vi.fn((room) => {
      const index = rooms.findIndex(
        (existing) => existing.inviteCode === room.inviteCode,
      );
      if (index >= 0) {
        rooms[index] = { ...room };
      } else {
        rooms.push({ ...room });
      }
      return true;
    }),
    removeRoom: vi.fn((inviteCode) => {
      rooms = rooms.filter((room) => room.inviteCode !== inviteCode);
      return true;
    }),
    getSenderLabel: vi.fn(() => label),
    setSenderLabel: vi.fn((next: string) => {
      label = next;
      return true;
    }),
  } as unknown as MockedStorage;
  return { storage, getRooms: () => rooms, getLabel: () => label };
}

function setup(initialRooms: SavedRoom[] = [], initialLabel = '') {
  const api = {
    createRoom: vi.fn(),
    getSnapshot: vi.fn(),
    sendText: vi.fn(),
    uploadFile: vi.fn(),
    deleteEntry: vi.fn(),
    closeRoom: vi.fn(),
    downloadFile: vi.fn(),
  } as unknown as RoomApi & { [K in keyof RoomApi]: ReturnType<typeof vi.fn> };
  const memory = createMemoryStorage(initialRooms, initialLabel);
  const browser: BrowserActions = {
    copyText: vi.fn().mockResolvedValue(true),
    downloadBlob: vi.fn(),
  };
  const onOpenRoom = vi.fn<(opened: OpenedRoom) => void>();
  const utils = render(
    <EntryScreen
      services={{ api, storage: memory.storage, browser }}
      notice={null}
      onOpenRoom={onOpenRoom}
    />,
  );
  return { api, ...memory, browser, onOpenRoom, ...utils };
}

describe('EntryScreen create room flow', () => {
  it('creates, shows credentials, saves locally and enters with an empty snapshot without extra requests', async () => {
    const user = userEvent.setup();
    const { api, storage, browser, onOpenRoom, getRooms } = setup();
    api.createRoom.mockResolvedValue(createdRoom);

    await user.click(screen.getByRole('button', { name: '创建房间' }));

    expect(await screen.findByDisplayValue('K7Q2M9')).toBeInTheDocument();
    expect(screen.getByDisplayValue('host-token-sensitive')).toBeInTheDocument();
    expect(screen.getByText(/不要发给其他成员/)).toBeInTheDocument();
    expect(storage.saveRoom).toHaveBeenCalledWith({
      inviteCode: 'K7Q2M9',
      hostToken: 'host-token-sensitive',
    });
    expect(getRooms()).toEqual([
      { inviteCode: 'K7Q2M9', hostToken: 'host-token-sensitive' },
    ]);

    await user.click(screen.getByRole('button', { name: '复制邀请码' }));
    expect(browser.copyText).toHaveBeenLastCalledWith('K7Q2M9');
    await user.click(screen.getByRole('button', { name: '复制管理 token' }));
    expect(browser.copyText).toHaveBeenLastCalledWith('host-token-sensitive');

    await user.click(screen.getByRole('button', { name: '导出管理凭证' }));
    expect(browser.downloadBlob).toHaveBeenCalledTimes(1);
    expect(api.createRoom).toHaveBeenCalledTimes(1);
    expect(api.getSnapshot).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '进入房间' }));

    expect(onOpenRoom).toHaveBeenCalledWith({
      inviteCode: 'K7Q2M9',
      hostToken: 'host-token-sensitive',
      snapshot: {
        room: {
          createdAt: createdRoom.createdAt,
          expiresAt: createdRoom.expiresAt,
        },
        entries: [],
      },
      notice: null,
    });
    expect(api.createRoom).toHaveBeenCalledTimes(1);
    expect(api.getSnapshot).not.toHaveBeenCalled();
  });

  it.each([
    {
      error: apiError(
        'rate_limited',
        429,
        '请求过于频繁，请稍后重试',
        7,
      ),
      text: /请求过于频繁.*7 秒/,
    },
    {
      error: apiError(
        'server_busy',
        503,
        '服务器暂时无法处理请求，请稍后重试',
        5,
      ),
      text: /服务器暂时无法处理请求.*5 秒/,
    },
    {
      error: apiError('network_error', 0, 'offline', null, 'network'),
      text: /网络异常/,
    },
  ])('keeps create retryable on failure without saving a half room %#', async ({ error, text }) => {
    const user = userEvent.setup();
    const { api, storage, onOpenRoom } = setup();
    api.createRoom.mockRejectedValue(error);

    await user.click(screen.getByRole('button', { name: '创建房间' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(storage.saveRoom).not.toHaveBeenCalled();
    expect(onOpenRoom).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '创建房间' })).toBeEnabled();
  });

  it('allows a manual retry after creation failure', async () => {
    const user = userEvent.setup();
    const { api } = setup();
    api.createRoom
      .mockRejectedValueOnce(apiError('network_error', 0, 'offline', null, 'network'))
      .mockResolvedValueOnce(createdRoom);

    await user.click(screen.getByRole('button', { name: '创建房间' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/网络异常/);

    await user.click(screen.getByRole('button', { name: '创建房间' }));

    expect(await screen.findByDisplayValue('K7Q2M9')).toBeInTheDocument();
    expect(api.createRoom).toHaveBeenCalledTimes(2);
  });

  it('keeps credentials visible and warns when local saving fails', async () => {
    const user = userEvent.setup();
    const { api, storage, onOpenRoom } = setup();
    api.createRoom.mockResolvedValue(createdRoom);
    storage.saveRoom.mockReturnValue(false);

    await user.click(screen.getByRole('button', { name: '创建房间' }));

    expect(await screen.findByText(/本机保存失败/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('host-token-sensitive')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '进入房间' }));
    expect(onOpenRoom).toHaveBeenCalledWith(
      expect.objectContaining({
        hostToken: 'host-token-sensitive',
        notice: expect.stringMatching(/本机保存失败/),
      }),
    );
  });

  it('blocks other entry flows while creating and still shows credentials when creation resolves late', async () => {
    const user = userEvent.setup();
    const { api, storage, onOpenRoom } = setup();
    let resolveCreate!: (room: CreatedRoom) => void;
    const pendingCreate = new Promise<CreatedRoom>((resolve) => {
      resolveCreate = resolve;
    });
    api.createRoom.mockReturnValue(pendingCreate);
    api.getSnapshot.mockResolvedValue(snapshot);
    fireEvent.change(screen.getByLabelText('邀请码'), {
      target: { value: 'K7Q2M9' },
    });

    await user.click(screen.getByRole('button', { name: '创建房间' }));

    expect(screen.getByRole('button', { name: '创建房间' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '进入房间' })).toBeDisabled();
    const form = screen.getByLabelText('邀请码').closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    expect(api.getSnapshot).not.toHaveBeenCalled();

    await act(async () => {
      resolveCreate(createdRoom);
      await pendingCreate;
    });

    expect(await screen.findByDisplayValue('K7Q2M9')).toBeInTheDocument();
    expect(screen.getByDisplayValue('host-token-sensitive')).toBeInTheDocument();
    expect(api.getSnapshot).not.toHaveBeenCalled();
    expect(onOpenRoom).not.toHaveBeenCalled();
    expect(storage.saveRoom).toHaveBeenCalledTimes(1);
  });
});

describe('EntryScreen invite-code and saved-room entry', () => {
  it('normalizes a valid code, fetches the snapshot, saves the record and opens the room', async () => {
    const user = userEvent.setup();
    const { api, storage, onOpenRoom } = setup();
    api.getSnapshot.mockResolvedValue(snapshot);

    await user.type(screen.getByLabelText('邀请码'), '  k7q2m9  ');
    await user.click(screen.getByRole('button', { name: '进入房间' }));

    expect(api.getSnapshot).toHaveBeenCalledWith('K7Q2M9');
    expect(storage.saveRoom).toHaveBeenCalledWith({
      inviteCode: 'K7Q2M9',
      hostToken: null,
    });
    expect(onOpenRoom).toHaveBeenCalledWith({
      inviteCode: 'K7Q2M9',
      hostToken: null,
      snapshot,
      notice: null,
    });
  });

  it('rejects an invalid code locally with the unified message and no API request', async () => {
    const user = userEvent.setup();
    const { api, storage, onOpenRoom } = setup();

    await user.type(screen.getByLabelText('邀请码'), 'BAD');
    await user.click(screen.getByRole('button', { name: '进入房间' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      '房间不存在或已关闭，请确认邀请码',
    );
    expect(api.getSnapshot).not.toHaveBeenCalled();
    expect(storage.saveRoom).not.toHaveBeenCalled();
    expect(onOpenRoom).not.toHaveBeenCalled();
  });

  it('does not save or open on room_not_found', async () => {
    const user = userEvent.setup();
    const { api, storage, onOpenRoom } = setup();
    api.getSnapshot.mockRejectedValue(
      apiError('room_not_found', 404, '服务文案'),
    );

    await user.type(screen.getByLabelText('邀请码'), 'K7Q2M9');
    await user.click(screen.getByRole('button', { name: '进入房间' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '房间不存在或已关闭，请确认邀请码',
    );
    expect(storage.saveRoom).not.toHaveBeenCalled();
    expect(onOpenRoom).not.toHaveBeenCalled();
  });

  it.each([
    {
      error: apiError('rate_limited', 429, '请求过于频繁，请稍后重试', 7),
      text: /请求过于频繁.*7 秒/,
    },
    {
      error: apiError('server_busy', 503, '服务器暂时无法处理请求，请稍后重试', 3),
      text: /服务器暂时无法处理请求.*3 秒/,
    },
    {
      error: apiError('network_error', 0, 'offline', null, 'network'),
      text: /网络异常/,
    },
  ])('shows failure details when snapshot request fails %#', async ({ error, text }) => {
    const user = userEvent.setup();
    const { api, storage, onOpenRoom } = setup();
    api.getSnapshot.mockRejectedValue(error);

    await user.type(screen.getByLabelText('邀请码'), 'K7Q2M9');
    await user.click(screen.getByRole('button', { name: '进入房间' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(storage.saveRoom).not.toHaveBeenCalled();
    expect(onOpenRoom).not.toHaveBeenCalled();
  });

  it('preserves an existing host token when the creator enters by code', async () => {
    const user = userEvent.setup();
    const saved: SavedRoom = {
      inviteCode: 'K7Q2M9',
      hostToken: 'existing-host-token',
    };
    const { api, storage, getRooms, onOpenRoom } = setup([saved]);
    api.getSnapshot.mockResolvedValue(snapshot);

    await user.type(screen.getByLabelText('邀请码'), 'k7q2m9');
    await user.click(screen.getByRole('button', { name: '进入房间' }));

    expect(storage.saveRoom).toHaveBeenCalledWith(saved);
    expect(getRooms()).toEqual([saved]);
    expect(onOpenRoom).toHaveBeenCalledWith(
      expect.objectContaining({
        inviteCode: 'K7Q2M9',
        hostToken: 'existing-host-token',
      }),
    );
  });

  it('opens a saved room with its token and keeps a 404 room removable locally', async () => {
    const user = userEvent.setup();
    const first: SavedRoom = {
      inviteCode: 'K7Q2M9',
      hostToken: 'saved-host-token',
    };
    const second: SavedRoom = {
      inviteCode: 'ABCD12',
      hostToken: null,
    };
    const { api, storage, onOpenRoom, getRooms } = setup([first, second]);
    api.getSnapshot.mockResolvedValueOnce(snapshot);

    await user.click(screen.getByRole('button', { name: '进入 K7Q2M9' }));
    expect(onOpenRoom).toHaveBeenCalledWith({
      inviteCode: 'K7Q2M9',
      hostToken: 'saved-host-token',
      snapshot,
      notice: null,
    });

    api.getSnapshot.mockRejectedValueOnce(
      apiError('room_not_found', 404, 'gone'),
    );
    await user.click(screen.getByRole('button', { name: '进入 ABCD12' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '房间不存在或已关闭，请确认邀请码',
    );
    expect(getRooms()).toEqual([first, second]);

    const callsBeforeRemove = api.getSnapshot.mock.calls.length;
    await user.click(screen.getByRole('button', { name: '仅移除本机记录' }));

    expect(getRooms()).toEqual([first]);
    expect(storage.removeRoom).toHaveBeenCalledWith('ABCD12');
    expect(api.getSnapshot).toHaveBeenCalledTimes(callsBeforeRemove);
    expect(screen.queryByRole('button', { name: '进入 ABCD12' })).toBeNull();
  });

  it('blocks a competing invite-code submit while a saved room is opening', async () => {
    const user = userEvent.setup();
    const saved: SavedRoom = {
      inviteCode: 'K7Q2M9',
      hostToken: 'saved-host-token',
    };
    const { api, onOpenRoom } = setup([saved]);
    let resolveSaved!: (snapshot: RoomSnapshot) => void;
    const pendingSaved = new Promise<RoomSnapshot>((resolve) => {
      resolveSaved = resolve;
    });
    api.getSnapshot.mockReturnValueOnce(pendingSaved);
    fireEvent.change(screen.getByLabelText('邀请码'), {
      target: { value: 'ABCD12' },
    });

    await user.click(screen.getByRole('button', { name: '进入 K7Q2M9' }));
    expect(screen.getByRole('button', { name: '进入房间' })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText('邀请码').closest('form')!);
    expect(api.getSnapshot).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSaved(snapshot);
      await pendingSaved;
    });

    expect(onOpenRoom).toHaveBeenCalledTimes(1);
    expect(onOpenRoom).toHaveBeenCalledWith({
      inviteCode: 'K7Q2M9',
      hostToken: 'saved-host-token',
      snapshot,
      notice: null,
    });
  });

  it('reports a local removal failure without replacing the 404 state or hiding the retry button', async () => {
    const user = userEvent.setup();
    const saved: SavedRoom = {
      inviteCode: 'ABCD12',
      hostToken: null,
    };
    const { api, storage, getRooms } = setup([saved]);
    api.getSnapshot.mockRejectedValue(
      apiError('room_not_found', 404, 'gone'),
    );
    await user.click(screen.getByRole('button', { name: '进入 ABCD12' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '房间不存在或已关闭，请确认邀请码',
    );
    storage.removeRoom.mockReturnValueOnce(false);

    await user.click(screen.getByRole('button', { name: '仅移除本机记录' }));

    const failureAlert = screen.getByRole('alert');
    expect(failureAlert).toHaveTextContent(
      '本机记录移除失败，请检查浏览器存储设置。',
    );
    expect(failureAlert).toHaveTextContent(
      '房间不存在或已关闭，请确认邀请码',
    );
    expect(failureAlert).not.toHaveTextContent('服务响应异常');
    expect(getRooms()).toEqual([saved]);
    expect(
      screen.getByRole('button', { name: '仅移除本机记录' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '仅移除本机记录' }));
    expect(getRooms()).toEqual([]);
    expect(
      screen.queryByRole('button', { name: '仅移除本机记录' }),
    ).toBeNull();
  });

  it('always offers a fixed local removal action for each saved room and keeps a failed removal retryable', async () => {
    const user = userEvent.setup();
    const first: SavedRoom = {
      inviteCode: 'K7Q2M9',
      hostToken: 'first-token',
    };
    const second: SavedRoom = {
      inviteCode: 'ABCD12',
      hostToken: null,
    };
    const { api, storage, getRooms } = setup([first, second]);
    storage.removeRoom.mockReturnValueOnce(false);

    await user.click(
      screen.getByRole('button', { name: '移除 K7Q2M9 的本机记录' }),
    );

    expect(api.getSnapshot).not.toHaveBeenCalled();
    expect(getRooms()).toEqual([first, second]);
    expect(screen.getByRole('alert')).toHaveTextContent(
      '本机记录移除失败，请检查浏览器存储设置。',
    );
    expect(
      screen.getByRole('button', { name: '移除 K7Q2M9 的本机记录' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '移除 ABCD12 的本机记录' }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: '移除 K7Q2M9 的本机记录' }),
    );

    expect(getRooms()).toEqual([second]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      screen.queryByRole('button', { name: '移除 K7Q2M9 的本机记录' }),
    ).toBeNull();
  });
});

describe('EntryScreen local sender label and notice', () => {
  it('saves sender label edits and restores them after remounting', async () => {
    const user = userEvent.setup();
    const initial = setup([], 'Old');
    const labelInput = screen.getByLabelText('本机展示标识');
    expect(labelInput).toHaveValue('Old');

    await user.clear(labelInput);
    await user.type(labelInput, 'Alice');
    expect(initial.storage.setSenderLabel).toHaveBeenLastCalledWith('Alice');
    expect(initial.getLabel()).toBe('Alice');

    initial.unmount();
    setup([], initial.getLabel());
    expect(screen.getByLabelText('本机展示标识')).toHaveValue('Alice');
  });

  it('shows a save failure without blocking room entry and does not adopt the unsaved value', async () => {
    const user = userEvent.setup();
    const { api, storage, getLabel, onOpenRoom } = setup([], 'Old');
    storage.setSenderLabel.mockReturnValue(false);
    api.getSnapshot.mockResolvedValue(snapshot);

    const labelInput = screen.getByLabelText('本机展示标识');
    await user.clear(labelInput);
    await user.type(labelInput, 'New');

    expect(screen.getByRole('alert')).toHaveTextContent(/展示标识保存失败/);
    expect(getLabel()).toBe('Old');

    await user.type(screen.getByLabelText('邀请码'), 'K7Q2M9');
    await user.click(screen.getByRole('button', { name: '进入房间' }));

    expect(onOpenRoom).toHaveBeenCalledTimes(1);
  });

  it('renders a parent notice on the entry screen', () => {
    setup();
    expect(screen.queryByText(/已离开/)).toBeNull();
    const memory = createMemoryStorage();
    render(
      <EntryScreen
        services={{
          api: {} as RoomApi,
          storage: memory.storage,
          browser: { copyText: vi.fn(), downloadBlob: vi.fn() },
        }}
        notice="已离开房间，但本机记录未能清理，请手动移除。"
        onOpenRoom={vi.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/未能清理/);
  });
});
