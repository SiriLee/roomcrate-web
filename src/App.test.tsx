import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, type Mock } from 'vitest';

import { readRuntimeConfig } from './app-config';
import { RoomCrateError } from './api/errors';
import type { RoomApi } from './api/room-api';
import type {
  CreatedRoom,
  RoomSnapshot,
} from './domain/types';
import type { BrowserActions } from './platform/browser-actions';
import type {
  RoomStorage,
  SavedRoom,
} from './platform/room-storage';
import type { AppServices } from './services';
import { i18n } from './i18n';
import { App } from './App';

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
      text: 'hello room',
    },
  ],
};

function createHarness(initialRooms: SavedRoom[] = [], initialLabel = '') {
  let rooms = [...initialRooms];
  let label = initialLabel;
  type MockedStorage = RoomStorage & { [K in keyof RoomStorage]: Mock };
  const storage = {
    listRooms: vi.fn(() => rooms.map((room) => ({ ...room }))),
    findByCode: vi.fn(
      (inviteCode) =>
        rooms.find((room) => room.inviteCode === inviteCode) ?? null,
    ),
    saveRoom: vi.fn((room: SavedRoom) => {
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
    removeRoom: vi.fn((inviteCode: string) => {
      rooms = rooms.filter((room) => room.inviteCode !== inviteCode);
      return true;
    }),
    getSenderLabel: vi.fn(() => label),
    setSenderLabel: vi.fn((next: string) => {
      label = next;
      return true;
    }),
  } as unknown as MockedStorage;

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
  const browser: BrowserActions = {
    copyText: vi.fn().mockResolvedValue(true),
    downloadBlob: vi.fn(),
  };
  const services: AppServices = {
    api,
    storage,
    browser,
    config: readRuntimeConfig(''),
  };
  return { services, api, storage, getRooms: () => rooms };
}

describe('App view wiring', () => {
  it('starts on the entry view even with saved rooms and does not auto-request', () => {
    const initialRoom: SavedRoom = {
      inviteCode: 'K7Q2M9',
      hostToken: 'saved-token',
    };
    const { services, api } = createHarness([initialRoom]);

    render(<App services={services} />);

    expect(screen.getByRole('button', { name: '创建房间' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '进入 K7Q2M9' })).toBeInTheDocument();
    expect(api.createRoom).not.toHaveBeenCalled();
    expect(api.getSnapshot).not.toHaveBeenCalled();
  });

  it('switches to the room after creating without fetching a snapshot, and returns to entry on reload without auto-opening', async () => {
    const user = userEvent.setup();
    const { services, api, storage, getRooms } = createHarness();
    api.createRoom.mockResolvedValue(createdRoom);
    const first = render(<App services={services} />);

    await user.click(screen.getByRole('button', { name: '创建房间' }));
    await user.click(await screen.findByRole('button', { name: '进入房间' }));

    expect(screen.getByRole('region', { name: '房间' })).toBeInTheDocument();
    expect(api.createRoom).toHaveBeenCalledTimes(1);
    expect(api.getSnapshot).not.toHaveBeenCalled();
    expect(getRooms()).toEqual([
      { inviteCode: 'K7Q2M9', hostToken: 'host-token-sensitive' },
    ]);

    first.unmount();
    render(<App services={services} />);

    expect(screen.getByRole('button', { name: '创建房间' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '进入 K7Q2M9' })).toBeInTheDocument();
    expect(api.getSnapshot).not.toHaveBeenCalled();
    expect(storage.listRooms).toHaveBeenCalled();
  });

  it('enters by invite code and shows the fetched snapshot in the room', async () => {
    const user = userEvent.setup();
    const { services, api } = createHarness();
    api.getSnapshot.mockResolvedValue(snapshot);
    render(<App services={services} />);

    await user.type(screen.getByLabelText('邀请码'), 'k7q2m9');
    await user.click(screen.getByRole('button', { name: '进入房间' }));

    expect(api.getSnapshot).toHaveBeenCalledWith('K7Q2M9');
    expect(screen.getByRole('region', { name: '房间' })).toBeInTheDocument();
    expect(screen.getByText('hello room')).toBeInTheDocument();
  });

  it('leaves by cleaning only the local record and returning to entry', async () => {
    const user = userEvent.setup();
    const saved: SavedRoom[] = [
      { inviteCode: 'K7Q2M9', hostToken: 'saved-token' },
    ];
    const { services, api, storage, getRooms } = createHarness(saved);
    api.getSnapshot.mockResolvedValue(snapshot);
    render(<App services={services} />);

    await user.click(screen.getByRole('button', { name: '进入 K7Q2M9' }));
    await screen.findByText('hello room');
    const callsBeforeLeave = api.getSnapshot.mock.calls.length;

    await user.click(screen.getByRole('button', { name: /离开/ }));

    expect(screen.getByRole('button', { name: '创建房间' })).toBeInTheDocument();
    expect(storage.removeRoom).toHaveBeenCalledWith('K7Q2M9');
    expect(getRooms()).toEqual([]);
    expect(api.getSnapshot).toHaveBeenCalledTimes(callsBeforeLeave);
  });

  it('returns to entry and warns when local cleanup fails on leave', async () => {
    const user = userEvent.setup();
    const saved: SavedRoom[] = [
      { inviteCode: 'K7Q2M9', hostToken: 'saved-token' },
    ];
    const { services, api, storage } = createHarness(saved);
    api.getSnapshot.mockResolvedValue(snapshot);
    storage.removeRoom.mockReturnValue(false);
    render(<App services={services} />);

    await user.click(screen.getByRole('button', { name: '进入 K7Q2M9' }));
    await screen.findByText('hello room');
    await user.click(screen.getByRole('button', { name: /离开/ }));

    expect(screen.getByRole('button', { name: '创建房间' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/未能清理/);
  });

  it('offers a direct retry from the entry list after leave cleanup fails and clears the stale notice after success', async () => {
    const user = userEvent.setup();
    const saved: SavedRoom[] = [
      { inviteCode: 'K7Q2M9', hostToken: 'saved-token' },
    ];
    const { services, api, storage, getRooms } = createHarness(saved);
    api.getSnapshot.mockResolvedValue(snapshot);
    storage.removeRoom.mockReturnValueOnce(false);
    render(<App services={services} />);

    await user.click(screen.getByRole('button', { name: '进入 K7Q2M9' }));
    await screen.findByText('hello room');
    await user.click(screen.getByRole('button', { name: /离开/ }));

    expect(screen.getByRole('button', { name: '创建房间' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/未能清理/);
    expect(getRooms()).toEqual(saved);
    const callsBeforeRemove = api.getSnapshot.mock.calls.length;

    await user.click(
      screen.getByRole('button', { name: '移除 K7Q2M9 的本机记录' }),
    );

    expect(getRooms()).toEqual([]);
    expect(screen.queryByRole('button', { name: '进入 K7Q2M9' })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(api.getSnapshot).toHaveBeenCalledTimes(callsBeforeRemove);
    expect(storage.removeRoom).toHaveBeenCalledTimes(2);
  });

  it('returns to entry and removes the local record exactly once after the creator closes the room', async () => {
    const user = userEvent.setup();
    const saved: SavedRoom[] = [
      { inviteCode: 'K7Q2M9', hostToken: 'saved-token' },
    ];
    const { services, api, storage, getRooms } = createHarness(saved);
    api.getSnapshot.mockResolvedValue(snapshot);
    api.closeRoom.mockResolvedValue(undefined);
    render(<App services={services} />);

    await user.click(screen.getByRole('button', { name: '进入 K7Q2M9' }));
    await screen.findByText('hello room');
    await user.click(screen.getByRole('button', { name: '关闭房间' }));
    await user.click(screen.getByRole('button', { name: '确认关闭房间' }));

    expect(
      await screen.findByRole('button', { name: '创建房间' }),
    ).toBeInTheDocument();
    expect(api.closeRoom).toHaveBeenCalledTimes(1);
    expect(api.closeRoom).toHaveBeenCalledWith('saved-token');
    expect(storage.removeRoom).toHaveBeenCalledTimes(1);
    expect(storage.removeRoom).toHaveBeenCalledWith('K7Q2M9');
    expect(getRooms()).toEqual([]);
    expect(screen.queryByRole('status')).toBeNull();
    expect(api.getSnapshot).toHaveBeenCalledTimes(1);
  });

  it('still returns to entry and warns when local cleanup fails after a successful server close', async () => {
    const user = userEvent.setup();
    const saved: SavedRoom[] = [
      { inviteCode: 'K7Q2M9', hostToken: 'saved-token' },
    ];
    const { services, api, storage, getRooms } = createHarness(saved);
    api.getSnapshot.mockResolvedValue(snapshot);
    api.closeRoom.mockResolvedValue(undefined);
    storage.removeRoom.mockReturnValueOnce(false);
    render(<App services={services} />);

    await user.click(screen.getByRole('button', { name: '进入 K7Q2M9' }));
    await screen.findByText('hello room');
    await user.click(screen.getByRole('button', { name: '关闭房间' }));
    await user.click(screen.getByRole('button', { name: '确认关闭房间' }));

    expect(
      await screen.findByRole('button', { name: '创建房间' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      /房间已关闭.*本机记录未能清理/,
    );
    expect(api.closeRoom).toHaveBeenCalledTimes(1);
    expect(getRooms()).toEqual(saved);
    expect(
      screen.getByRole('button', { name: '移除 K7Q2M9 的本机记录' }),
    ).toBeInTheDocument();
  });

  it('does not warn when the local record was already absent before a successful close', async () => {
    const user = userEvent.setup();
    const saved: SavedRoom[] = [
      { inviteCode: 'K7Q2M9', hostToken: 'saved-token' },
    ];
    const { services, api, storage, getRooms } = createHarness(saved);
    api.getSnapshot.mockResolvedValue(snapshot);
    api.closeRoom.mockResolvedValue(undefined);
    render(<App services={services} />);

    await user.click(screen.getByRole('button', { name: '进入 K7Q2M9' }));
    await screen.findByText('hello room');
    storage.removeRoom('K7Q2M9');
    await user.click(screen.getByRole('button', { name: '关闭房间' }));
    await user.click(screen.getByRole('button', { name: '确认关闭房间' }));

    expect(
      await screen.findByRole('button', { name: '创建房间' }),
    ).toBeInTheDocument();
    expect(getRooms()).toEqual([]);
    expect(screen.queryByRole('status')).toBeNull();
    expect(storage.removeRoom).toHaveBeenCalledTimes(2);
  });

  it('ignores a late close success after the user left and entered another room', async () => {
    const user = userEvent.setup();
    const saved: SavedRoom[] = [
      { inviteCode: 'K7Q2M9', hostToken: 'first-token' },
      { inviteCode: 'ABCD12', hostToken: 'second-token' },
    ];
    const secondSnapshot = {
      room: snapshot.room,
      entries: [
        {
          ...snapshot.entries[0],
          id: 'e_two',
          text: 'room B',
        },
      ],
    };
    const { services, api, storage, getRooms } = createHarness(saved);
    api.getSnapshot.mockImplementation((code: string) =>
      Promise.resolve(code === 'K7Q2M9' ? snapshot : secondSnapshot),
    );
    let resolveClose!: () => void;
    const pendingClose = new Promise<void>((resolve) => {
      resolveClose = resolve;
    });
    api.closeRoom.mockReturnValueOnce(pendingClose);
    render(<App services={services} />);

    await user.click(screen.getByRole('button', { name: '进入 K7Q2M9' }));
    await screen.findByText('hello room');
    await user.click(screen.getByRole('button', { name: '关闭房间' }));
    await user.click(screen.getByRole('button', { name: '确认关闭房间' }));
    await user.click(screen.getByRole('button', { name: /离开/ }));
    await screen.findByRole('button', { name: '进入 ABCD12' });
    await user.click(screen.getByRole('button', { name: '进入 ABCD12' }));
    await screen.findByText('room B');

    await act(async () => {
      resolveClose();
      await pendingClose;
    });

    expect(screen.getByRole('region', { name: '房间' })).toBeInTheDocument();
    expect(screen.getByText('room B')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '创建房间' })).toBeNull();
    expect(getRooms()).toEqual([
      { inviteCode: 'ABCD12', hostToken: 'second-token' },
    ]);
    expect(storage.removeRoom).toHaveBeenCalledWith('K7Q2M9');
    expect(storage.removeRoom).not.toHaveBeenCalledWith('ABCD12');
  });

  it('renders English flows and re-translates a displayed error when the language changes', async () => {
    const user = userEvent.setup();
    await i18n.changeLanguage('en');
    const { services, api } = createHarness([
      { inviteCode: 'K7Q2M9', hostToken: null },
    ]);
    api.getSnapshot.mockRejectedValue(
      new RoomCrateError({
        kind: 'api',
        status: 503,
        code: 'server_busy',
        message: '服务端中文提示',
        retryAfterSeconds: 5,
      }),
    );

    render(<App services={services} />);

    expect(screen.getByRole('button', { name: 'Create room' })).toBeInTheDocument();
    expect(screen.getByLabelText('Invite code')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enter K7Q2M9' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The server is temporarily unavailable. Try again later. Retry in 5s.',
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('服务端中文提示');

    await act(async () => {
      await i18n.changeLanguage('zh-CN');
    });

    expect(screen.getByRole('button', { name: '进入 K7Q2M9' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      '服务器暂时无法处理请求，请稍后重试（请 5 秒后重试）',
    );
  });
});
