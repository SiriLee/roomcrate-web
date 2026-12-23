import { useState, type JSX } from 'react';
import { AppShell } from './AppShell';

import {
  EntryScreen,
  type OpenedRoom,
} from './features/entry/EntryScreen';
import { RoomScreen } from './features/room/RoomScreen';
import type { TranslationKey } from './i18n';
import type { AppServices } from './services';

type AppView =
  | { name: 'entry'; notice: TranslationKey | null }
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
        ? 'app.notice.closedCleanupFailed'
        : 'app.notice.leaveCleanupFailed';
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
