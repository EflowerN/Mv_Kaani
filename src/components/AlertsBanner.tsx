import { useCallback, useMemo, useState } from 'react';
import { CheckCircle2, ChevronRight, MapPin, Navigation } from 'lucide-react';
import type { LangMode, MetAlert } from '../types/api';
import { alertLevelStyle, formatMvtTime } from '../utils/format';
import { t } from '../utils/i18n';
import { buildAtollAlertGroups, highestAlertLevel } from '../utils/atollAlerts';
import { ATOLL_MAP_ATTRIBUTION, atollAt, projectToAtollMap } from '../utils/atollMap';
import type { UserLocation } from '../utils/location';
import { AtollAlertMap } from './AtollAlertMap';
import { AtollAlertPopup } from './AtollAlertPopup';

interface AlertsBannerProps {
  alerts: MetAlert[];
  lang: LangMode;
  capturedAt?: string | null;
  /** The reader's position, once shared: their atoll gets its own line and a pin on the map */
  userLocation?: UserLocation | null;
}

export function AlertsBanner({ alerts, lang, capturedAt, userLocation }: AlertsBannerProps) {
  const [selectedAtoll, setSelectedAtoll] = useState<string | null>(null);
  const closePopup = useCallback(() => setSelectedAtoll(null), []);
  const userAtoll = useMemo(() => (userLocation ? atollAt(userLocation) : null), [userLocation]);

  const activeAlerts = alerts.filter((a) => a.active);

  if (activeAlerts.length === 0) {
    return (
      <div className="rounded-lg bg-[#13161b] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[#c9d1d9]">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          <span>{t(lang, 'noActiveAlerts')}</span>
        </div>
        {capturedAt && (
          <span className="inline-flex items-baseline gap-1.5 text-[11px] text-[#7d8590]">
            <span>{t(lang, 'checked')}</span>
            <span dir="ltr" className="num">
              {formatMvtTime(capturedAt)}
            </span>
          </span>
        )}
      </div>
    );
  }

  const groups = buildAtollAlertGroups(activeAlerts);
  const overallLevel = highestAlertLevel(activeAlerts);
  const overallStyle = overallLevel ? alertLevelStyle(overallLevel) : null;
  const selectedGroup = selectedAtoll
    ? groups.find((group) => group.code === selectedAtoll) ?? null
    : null;
  const userGroup = userAtoll ? groups.find((group) => group.code === userAtoll.code) ?? null : null;
  const userStyle = userGroup?.level ? alertLevelStyle(userGroup.level) : null;

  return (
    <>
      {/* One combined map for every active alert, coloured by the strongest level per atoll */}
      <div className="space-y-2 rounded-lg bg-[#0f1217] p-3">
        <div className="flex items-center justify-between gap-2 text-[11px] text-[#9aa4b2]">
          <div className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-[#7d8590]" />
            {t(lang, 'alertStatus')}
          </div>
          {overallStyle && (
            <span
              className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold font-sans ${overallStyle.badge}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${overallStyle.dot}`} />
              {overallStyle.label}
            </span>
          )}
        </div>
        {userGroup && (
          <button
            type="button"
            onClick={() => setSelectedAtoll(userGroup.code)}
            aria-haspopup="dialog"
            className="flex w-full items-center justify-between gap-2 rounded bg-[#13161b] px-2.5 py-1.5 text-xs hover:bg-[#181c23] transition cursor-pointer"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[#c9d1d9]">
              <Navigation className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
              <span>{t(lang, 'yourAtoll')}</span>
              <span className="truncate font-sans font-semibold text-[#f1f3f5]">{userGroup.name}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5">
              {userStyle ? (
                <span
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold font-sans ${userStyle.badge}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${userStyle.dot}`} />
                  {userStyle.label}
                </span>
              ) : (
                <span className="text-[11px] text-[#7d8590]">{t(lang, 'notAffected')}</span>
              )}
              <ChevronRight className="h-3.5 w-3.5 text-[#7d8590] rtl:rotate-180" />
            </span>
          </button>
        )}
        <AtollAlertMap
          groups={groups}
          lang={lang}
          selectedAtoll={selectedAtoll}
          onSelectAtoll={setSelectedAtoll}
          totalAlerts={activeAlerts.length}
          userPoint={
            userAtoll && userLocation
              ? projectToAtollMap(userLocation.lat, userLocation.lon)
              : null
          }
        />
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[9px]">
          <span className="text-[#7d8590]">{t(lang, 'tapAtollHint')}</span>
          <span className="text-[#5f6b7a]">{ATOLL_MAP_ATTRIBUTION}</span>
        </div>
      </div>

      {selectedGroup && (
        <AtollAlertPopup group={selectedGroup} lang={lang} onClose={closePopup} />
      )}
    </>
  );
}
