import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { CloudOff, RefreshCw, X } from 'lucide-react';
import type { LangMode } from '../types/api';
import { t } from '../utils/i18n';

// How often an open tab asks the server for a newer service worker
const UPDATE_CHECK_MS = 15 * 60 * 1000;

interface PwaUpdatePromptProps {
  lang: LangMode;
}

export function PwaUpdatePrompt({ lang }: PwaUpdatePromptProps) {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const check = () => {
        if (navigator.onLine && !registration.installing) registration.update().catch(() => {});
      };
      setInterval(check, UPDATE_CHECK_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    },
  });

  useEffect(() => {
    if (!offlineReady) return;
    const id = setTimeout(() => setOfflineReady(false), 4000);
    return () => clearTimeout(id);
  }, [offlineReady, setOfflineReady]);

  if (!needRefresh && !offlineReady) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 pointer-events-none"
    >
      <div className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-lg border border-[#2a303c] bg-[#161a21] px-3.5 py-2.5 shadow-lg shadow-black/40">
        {needRefresh ? (
          <>
            <RefreshCw className="h-4 w-4 shrink-0 text-[#58a6ff]" />
            <span className="flex-1 text-xs text-[#e6e9ee]">{t(lang, 'updateAvailable')}</span>
            <button
              type="button"
              onClick={() => updateServiceWorker(true)}
              className="shrink-0 rounded bg-[#e6e9ee] px-2.5 py-1 text-xs font-semibold text-[#0d0f12] hover:bg-white transition cursor-pointer"
            >
              {t(lang, 'updateReload')}
            </button>
            <button
              type="button"
              onClick={() => setNeedRefresh(false)}
              className="shrink-0 text-xs text-[#8b949e] hover:text-white transition cursor-pointer"
            >
              {t(lang, 'updateLater')}
            </button>
          </>
        ) : (
          <>
            <CloudOff className="h-4 w-4 shrink-0 text-emerald-400" />
            <span className="flex-1 text-xs text-[#e6e9ee]">{t(lang, 'offlineReady')}</span>
            <button
              type="button"
              onClick={() => setOfflineReady(false)}
              aria-label="Dismiss"
              className="shrink-0 text-[#8b949e] hover:text-white transition cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
