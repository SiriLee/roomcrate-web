import { useEffect, useRef, useState, type ReactNode } from 'react';

const compact = window.matchMedia?.('(max-width: 800px)');

export function RoomSidebar({ children }: { children: ReactNode }) {
  const [mobile, setMobile] = useState(compact?.matches ?? false);
  const drawer = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const update = () => setMobile(compact?.matches ?? false);
    compact?.addEventListener('change', update);
    return () => compact?.removeEventListener('change', update);
  }, []);

  if (!mobile) {
    return <aside className="sidebar" aria-label="房间菜单">{children}</aside>;
  }

  return (
    <>
      <button className="menu-toggle" aria-label="房间菜单" aria-haspopup="dialog"
        onClick={() => drawer.current?.showModal()}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 5h18M3 12h18M3 19h18" stroke="currentColor" strokeWidth="2" />
        </svg>
      </button>
      <dialog className="sidebar" ref={drawer} aria-label="房间菜单"
        onClick={event => {
          if (event.target === event.currentTarget &&
              event.clientX > event.currentTarget.getBoundingClientRect().right) {
            drawer.current?.close();
          }
        }}>
        <header>房间菜单<button aria-label="收起菜单" onClick={() => drawer.current?.close()}>×</button></header>
        {children}
      </dialog>
    </>
  );
}
