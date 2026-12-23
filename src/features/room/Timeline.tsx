import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { useT } from '../../i18n';

export function Timeline({ children }: { children: ReactNode }) {
  const { t } = useT();
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);

  useLayoutEffect(() => {
    const box = viewport.current;
    if (!following || !box || !content.current) return;
    const follow = () => { box.scrollTop = box.scrollHeight; };
    follow();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(follow);
    observer.observe(content.current);
    observer.observe(box);
    return () => observer.disconnect();
  }, [following]);

  return (
    <div className="timeline">
      <div ref={viewport} className="scroll" tabIndex={0} aria-label={t('timeline.logAria')}
        role="region" onScroll={({ currentTarget: box }) => {
          setFollowing(box.scrollHeight - box.scrollTop - box.clientHeight < 32);
        }}>
        <div ref={content}>{children}</div>
      </div>
      {!following && <button onClick={() => setFollowing(true)}>{t('timeline.jumpLatest')}</button>}
    </div>
  );
}
