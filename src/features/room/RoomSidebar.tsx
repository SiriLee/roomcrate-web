import { useEffect, useRef, useState, type ReactNode } from 'react';

import { useT } from '../../i18n';

const compact = window.matchMedia?.('(max-width: 800px)');

export function RoomSidebar({ children }: { children: ReactNode }) {
  const { t } = useT();
  const [mobile, setMobile] = useState(compact?.matches ?? false);
  const drawer = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const update = () => setMobile(compact?.matches ?? false);
    compact?.addEventListener('change', update);
    return () => compact?.removeEventListener('change', update);
  }, []);

  if (!mobile) {
    return <aside className="sidebar" aria-label={t('sidebar.menu')}>{children}</aside>;
  }

  return (
    <>
      <button className="menu-toggle" aria-label={t('sidebar.menu')} aria-haspopup="dialog"
        onClick={() => drawer.current?.showModal()}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 5h18M3 12h18M3 19h18" stroke="currentColor" strokeWidth="2" />
        </svg>
      </button>
      <dialog className="sidebar" ref={drawer} aria-label={t('sidebar.menu')}
        onClick={event => {
          if (event.target === event.currentTarget &&
              event.clientX > event.currentTarget.getBoundingClientRect().right) {
            drawer.current?.close();
          }
        }}>
        <header>{t('sidebar.menu')}<button aria-label={t('sidebar.close')} onClick={() => drawer.current?.close()}>×</button></header>
        {children}
      </dialog>
    </>
  );
}
