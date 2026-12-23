import { useRef, useState, type ReactNode } from 'react';

import {
  LOCALE_LABELS,
  SUPPORTED_LOCALES,
  setLocale,
  useT,
  type Locale,
} from './i18n';
import {
  AvatarContext, avatars, colors, modes, readSettings, saveSettings, type defaults,
} from './platform/appearance';

export function AppShell({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(readSettings);
  const [saveFailures, setSaveFailures] = useState({
    appearance: false,
    language: false,
  });
  const dialog = useRef<HTMLDialogElement>(null);
  const { t, locale } = useT();

  function change(patch: Partial<typeof defaults>) {
    const next = { ...settings, ...patch };
    setSettings(next);
    const saved = saveSettings(next);
    setSaveFailures((current) => ({ ...current, appearance: !saved }));
  }

  async function changeLanguage(next: Locale) {
    const saved = await setLocale(next);
    setSaveFailures((current) => ({ ...current, language: !saved }));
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
          <span aria-hidden="true">{settings.avatar}</span> {t('app.settings.open')}
        </button>
      </header>
      <dialog ref={dialog} aria-label={t('app.settings.title')}>
        <header>
          <h2>{t('app.settings.title')}</h2>
          <button aria-label={t('app.settings.close')} onClick={() => dialog.current?.close()}>×</button>
        </header>
        <fieldset>
          <legend>{t('app.settings.appearance')}</legend>
          {modes.map((mode) =>
            <button key={mode} aria-pressed={mode === settings.mode}
              onClick={() => change({ mode })}>{t(`app.settings.modes.${mode}`)}</button>)}
        </fieldset>
        <fieldset>
          <legend>{t('app.settings.themeColor')}</legend>
          {colors.map((color) => {
            const name = t(`app.settings.colors.${color}`);
            return (
            <button key={color} aria-label={name} title={name} data-color={color}
              aria-pressed={color === settings.color} onClick={() => change({ color })}>
              <span className="swatch" />
            </button>
            );
          })}
        </fieldset>
        <fieldset>
          <legend>{t('app.settings.avatar')}</legend>
          {avatars.map(avatar =>
            <button key={avatar} aria-pressed={avatar === settings.avatar}
              onClick={() => change({ avatar })}>{avatar}</button>)}
        </fieldset>
        <fieldset>
          <legend>{t('app.settings.language')}</legend>
          {SUPPORTED_LOCALES.map((supported) =>
            <button key={supported} aria-pressed={supported === locale}
              onClick={() => void changeLanguage(supported)}>
              {LOCALE_LABELS[supported]}
            </button>)}
        </fieldset>
        <small>{t('app.settings.avatarNote')}</small>
        {saveFailures.appearance && <p role="alert">{t('app.settings.appearanceSaveFailed')}</p>}
        {saveFailures.language && <p role="alert">{t('app.settings.languageSaveFailed')}</p>}
      </dialog>
      <AvatarContext.Provider value={settings.avatar}>
        <main>{children}</main>
      </AvatarContext.Provider>
    </div>
  );
}
