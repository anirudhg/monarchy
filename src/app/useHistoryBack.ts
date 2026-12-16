import { useEffect, useRef } from 'react';

/**
 * Makes the system Back (Android's gesture and button, a browser's back button) close the top
 * page, as the back link does, instead of leaving Monarchy. It keeps one history entry per page
 * open in the tab showing: an entry is added as a page opens, and taken off as it closes in the
 * app. iOS has no system Back, and Safari's own back swipe would fight the app's, so it's off
 * there.
 */
export function useHistoryBack(
  depth: number,
  onBack: () => void,
  enabled: boolean,
  history: History = window.history,
  target: EventTarget = window,
) {
  // Entries added past the one Monarchy opened on, and pops the app made itself.
  const pushed = useRef(0);
  const ownPops = useRef(0);
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  });

  useEffect(() => {
    if (!enabled) return;
    const onPop = () => {
      if (ownPops.current > 0) {
        ownPops.current -= 1;
        return;
      }
      if (pushed.current === 0) return;
      pushed.current -= 1;
      latest.current();
    };
    target.addEventListener('popstate', onPop);
    return () => {
      target.removeEventListener('popstate', onPop);
    };
  }, [enabled, target]);

  useEffect(() => {
    if (!enabled) return;
    while (pushed.current < depth) {
      pushed.current += 1;
      history.pushState({ monarchyPage: pushed.current }, '');
    }
    if (pushed.current > depth) {
      const extra = pushed.current - depth;
      pushed.current = depth;
      ownPops.current += 1;
      history.go(-extra);
    }
  }, [depth, enabled, history]);
}
