import { useEffect, useRef } from 'react';
import { CheckCircle2, Clock, MapPin, X } from 'lucide-react';
import type { LangMode } from '../types/api';
import type { AtollAlertGroup } from '../utils/atollAlerts';
import { alertLevelStyle, formatMvtTime } from '../utils/format';
import { t } from '../utils/i18n';

interface AtollAlertPopupProps {
  group: AtollAlertGroup;
  lang: LangMode;
  onClose: () => void;
}

export function AtollAlertPopup({ group, lang, onClose }: AtollAlertPopupProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const levelStyle = group.level ? alertLevelStyle(group.level) : null;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    closeRef.current?.focus();

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="atoll-alert-popup-title"
        className="max-h-[85vh] w-full overflow-y-auto rounded-t-2xl border border-[#2a303a] bg-[#13161b] p-4 shadow-2xl sm:max-w-lg sm:rounded-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id="atoll-alert-popup-title" className="text-lg font-semibold text-[#f1f3f5]">
              {group.name}
            </h3>
            {levelStyle && (
              <span
                className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold font-sans ${levelStyle.badge}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${levelStyle.dot}`} />
                {levelStyle.label}
              </span>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'close')}
            className="cursor-pointer rounded-md border border-[#2a303a] p-1.5 text-[#9aa4b2] transition hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {group.alerts.length === 0 ? (
          <div className="mt-5 flex items-center gap-2 text-sm text-[#c9d1d9]">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            <span>{t(lang, 'noActiveAlerts')}</span>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {group.alerts.map((alert) => {
              const isDv =
                lang === 'dv' && Boolean(alert.title_dv || alert.description_dv || alert.area_dv);
              const title =
                lang === 'dv' ? alert.title_dv || alert.title : alert.title || alert.title_dv;
              const desc =
                lang === 'dv'
                  ? alert.description_dv || alert.description
                  : alert.description || alert.description_dv;
              const area =
                lang === 'dv' ? alert.area_dv || alert.area : alert.area || alert.area_dv;
              const start = alert.onset_at
                ? formatMvtTime(alert.onset_at, { withDate: true })
                : null;
              const end = alert.expires_at
                ? formatMvtTime(alert.expires_at, { withDate: true })
                : null;

              return (
                <div key={alert.alert_key} className="space-y-2">
                  {title && (
                    <h4
                      className={
                        isDv
                          ? 'font-dv text-base text-[#f1f3f5]'
                          : 'text-sm font-semibold text-[#f1f3f5]'
                      }
                    >
                      {title}
                    </h4>
                  )}
                  {desc && (
                    <p
                      className={
                        isDv
                          ? 'font-dv text-sm text-[#d0d7de]'
                          : 'text-xs leading-relaxed text-[#d0d7de]'
                      }
                    >
                      {desc}
                    </p>
                  )}
                  {(start || end) && (
                    <div className="flex items-center gap-2 text-xs text-[#9aa4b2]">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-[#7d8590]" />
                      <span dir="ltr" className="num">
                        {start && end ? `${start} – ${end}` : start ?? end}
                      </span>
                    </div>
                  )}
                  {area && (
                    <div className="flex items-center gap-2 text-xs text-[#9aa4b2]">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[#7d8590]" />
                      <span className={isDv ? 'font-dv' : ''}>{area}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
