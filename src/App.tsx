import { useState, type JSX } from 'react';
import { AppShell } from './AppShell';

import {
  EntryScreen,
  type OpenedRoom,
} from './features/entry/EntryScreen';
import { RoomScreen } from './features/room/RoomScreen';
import type { AppServices } from './services';

type AppView =
  | { name: 'entry'; notice: string | null }
  | ({ name: 'room' } & OpenedRoom);

export function App({ services }: { services: AppServices }): JSX.Element {
  const [view, setView] = useState<AppView>({
    name: 'entry',
    notice: null,
  });

  function openRoom(opened: OpenedRoom) {
    setView({ name: 'room', ...opened });
  }

  function returnToEntry(
    inviteCode: string,
    action: 'leave' | 'closed',
  ) {
    const removed = services.storage.removeRoom(inviteCode);
    const notice = removed
      ? null
      : action === 'closed'
        ? '房间已关闭，但本机记录未能清理，请手动移除。'
        : '已离开房间，但本机记录未能清理，请手动移除。';
    setView((current) => {
      if (
        current.name !== 'room' ||
        current.inviteCode !== inviteCode
      ) {
        return current;
      }
      return { name: 'entry', notice };
    });
  }

  function dismissEntryNotice() {
    setView((current) =>
      current.name === 'entry' && current.notice !== null
        ? { ...current, notice: null }
        : current,
    );
  }

  if (view.name === 'room') {
    return (
      <AppShell>
        <RoomScreen
          key={view.inviteCode}
          inviteCode={view.inviteCode}
          hostToken={view.hostToken}
          initialSnapshot={view.snapshot}
          notice={view.notice}
          services={services}
          onBack={() => setView({ name: 'entry', notice: null })}
          onLeaveLocal={() => returnToEntry(view.inviteCode, 'leave')}
          onClosed={() => returnToEntry(view.inviteCode, 'closed')}
        />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <EntryScreen
        services={services}
        notice={view.notice}
        onOpenRoom={openRoom}
        onDismissNotice={dismissEntryNotice}
      />
    </AppShell>
  );
}
