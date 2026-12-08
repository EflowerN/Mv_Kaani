import { AlertTriangle, CheckCircle2, Clock, MapPin } from 'lucide-react';
import type { LangMode, MetAlert } from '../types/api';
import { alertLevelStyle, formatMvtTime, formatRelativeTime } from '../utils/format';
import { t } from '../utils/i18n';

function alertInEffect(onsetAt: string | null, expiresAt: string): boolean {
  const now = Date.now();
  const onset = onsetAt ? Date.parse(onsetAt) : NaN;
  return (Number.isNaN(onset) || onset <= now) && Date.parse(expiresAt) > now;
}

interface AlertsBannerProps {
  alerts: MetAlert[];
  lang: LangMode;
  capturedAt?: string | null;
  compact?: boolean;
}

export function AlertsBanner({
  alerts,
  lang,
  capturedAt,
  compact = false,
}: AlertsBannerProps) {
  const activeAlerts = alerts.filter((a) => a.active);

  if (activeAlerts.length === 0) {
    return (
      <div className="surface rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[#c9d1d9]">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          <span>{t(lang, 'noActiveAlerts')}</span>
        </div>
        {capturedAt && (
          <span className="inline-flex items-baseline gap-1.5 text-[11px] text-[#7d8590]">
            <span>{t(lang, 'checked')}</span>
            <span dir="ltr" className="num">
              {formatMvtTime(capturedAt)} MVT
            </span>
          </span>
        )}
      </div>
    );
  }

  const list = compact ? activeAlerts.slice(0, 2) : activeAlerts;

  return (
    <div className="space-y-2.5">
      {list.map((alert) => {
        const style = alertLevelStyle(alert.level);
        const title = lang === 'dv' ? alert.title_dv || alert.title : alert.title || alert.title_dv;
        const desc =
          lang === 'dv'
            ? alert.description_dv || alert.description
            : alert.description || alert.description_dv;
        const area = lang === 'dv' ? alert.area_dv || alert.area : alert.area || alert.area_dv;
        const isDv = lang === 'dv' && Boolean(alert.title_dv || alert.description_dv);

        return (
          <div
            key={alert.alert_key}
            className={`rounded-lg border ${style.border} ${style.bg} p-4 space-y-2`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold font-sans ${style.badge}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                  {style.label}
                </span>
                {alert.type && <span className="text-xs text-[#9aa4b2]">{alert.type}</span>}
              </div>
              {(alert.onset_at || alert.expires_at) &&
                (alert.expires_at && alertInEffect(alert.onset_at, alert.expires_at) ? (
                  // Already started: the end time is what matters
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#9aa4b2]">
                    <Clock className="h-3.5 w-3.5 text-[#7d8590]" />
                    <span>{t(lang, 'alertUntil')}</span>
                    <span dir="ltr" className="num">
                      {formatMvtTime(alert.expires_at, { withDate: true })} MVT ·{' '}
                      {formatRelativeTime(alert.expires_at)}
                    </span>
                  </span>
                ) : (
                  <span dir="ltr" className="inline-flex items-center gap-1 num text-[11px] text-[#9aa4b2]">
                    <Clock className="h-3.5 w-3.5 text-[#7d8590]" />
                    {alert.onset_at ? formatMvtTime(alert.onset_at, { withDate: true }) : ''}
                    {alert.expires_at
                      ? ` – ${formatMvtTime(alert.expires_at, { withDate: true })} MVT`
                      : ''}
                  </span>
                ))}
            </div>

            {title && (
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-[#e0b853] shrink-0 mt-0.5" />
                <h4
                  className={
                    isDv
                      ? 'font-dv text-base text-[#f1f3f5]'
                      : 'text-sm font-semibold text-[#f1f3f5]'
                  }
                >
                  {title}
                </h4>
              </div>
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

            {(area || alert.atolls.length > 0) && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-[#9aa4b2]">
                <MapPin className="h-3.5 w-3.5 text-[#7d8590]" />
                {area && <span className={isDv ? 'font-dv' : ''}>{area}</span>}
                {alert.atolls.map((atoll) => (
                  <span
                    key={atoll}
                    className="rounded bg-[#0f1217] border border-[#242933] px-1.5 py-0.5 text-[10px] num"
                  >
                    {atoll}
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
