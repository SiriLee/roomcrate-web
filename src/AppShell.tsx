import { useRef, useState, type ReactNode } from 'react';

import {
  AvatarContext, avatars, colors, modes, readSettings, saveSettings, type defaults,
} from './platform/appearance';

export function AppShell({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(readSettings);
  const [temporary, setTemporary] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  function change(patch: Partial<typeof defaults>) {
    const next = { ...settings, ...patch };
    setSettings(next);
    setTemporary(!saveSettings(next));
  }

  return (
    <div className="app" data-mode={settings.mode} data-color={settings.color}>
      <header className="topbar">
        <strong>
          <svg width="30" height="32" viewBox="0 0 30 32" aria-hidden="true">
            <path fill="currentColor" d="M15 0 29 8v16l-14 8-14-8V8Z" />
            <path d="m1 8 14 8 14-8M15 16v16M8 4l14 8v6" stroke="var(--surface)" strokeWidth="2.2" fill="none" />
          </svg>
          RoomCrate
        </strong>
        <button onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
          <span aria-hidden="true">{settings.avatar}</span> 个性化
        </button>
      </header>
      <dialog ref={dialog} aria-label="个性化">
        <header>
          <h2>个性化</h2>
          <button aria-label="关闭设置" onClick={() => dialog.current?.close()}>×</button>
        </header>
        <fieldset>
          <legend>外观</legend>
          {Object.entries(modes).map(([mode, name]) =>
            <button key={mode} aria-pressed={mode === settings.mode}
              onClick={() => change({ mode })}>{name}</button>)}
        </fieldset>
        <fieldset>
          <legend>主题色</legend>
          {Object.entries(colors).map(([color, name]) =>
            <button key={color} aria-label={name} title={name} data-color={color}
              aria-pressed={color === settings.color} onClick={() => change({ color })}>
              <span className="swatch" />
            </button>)}
        </fieldset>
        <fieldset>
          <legend>消息头像</legend>
          {avatars.map(avatar =>
            <button key={avatar} aria-pressed={avatar === settings.avatar}
              onClick={() => change({ avatar })}>{avatar}</button>)}
        </fieldset>
        <small>外观仅在本机生效。支持头像的房间会在新消息和文件旁显示所选头像。</small>
        {temporary && <p role="alert">无法保存外观，本次使用仍然有效。</p>}
      </dialog>
      <AvatarContext.Provider value={avatars.indexOf(settings.avatar)}>
        <main>{children}</main>
      </AvatarContext.Provider>
    </div>
  );
}
