import { memo, useMemo } from 'react';
import type { KaaniStorm, LangMode, SpeedUnit } from '../types/api';
import { convertTextUnits, severityColor } from '../utils/format';
import { t } from '../utils/i18n';

interface SeverityTimelineProps {
  storm: KaaniStorm | null;
  lang: LangMode;
  speedUnit: SpeedUnit;
  selectedDay: number | null;
  todayDay: number | null;
  onSelectDay: (day: number) => void;
}

export const SeverityTimeline = memo(function SeverityTimeline({
  storm,
  lang,
  speedUnit,
  selectedDay,
  todayDay,
  onSelectDay,
}: SeverityTimelineProps) {
  const week = storm?.week ?? [];
  if (!week.length) return null;

  const isRtl = lang === 'dv';
  const peakSet = new Set(storm?.peak ?? []);
  const trackDays = new Set((storm?.track ?? []).map((pt) => pt.day));

  const crossingStartDay = storm?.crossing_opens
    ? new Date(storm.crossing_opens).getDate()
    : null;
  const crossingEndDay = storm?.crossing_closes
    ? new Date(storm.crossing_closes).getDate()
    : null;

  // Align SVG curve to grid columns; mirror X coordinates in RTL so curve matches RTL column order
  const svgMetrics = useMemo(() => {
    const n = week.length;
    const W = 1000;
    const H = 86;
    const topPad = 24;
    const bottomPad = 14;
    const plotH = H - topPad - bottomPad;

    const pts = week.map((item, idx) => {
      const colIdx = isRtl ? n - 1 - idx : idx;
      const x = ((colIdx + 0.5) / n) * W;
      const sev = Math.max(0, Math.min(100, item.severity ?? 0));
      const y = topPad + ((100 - sev) / 100) * plotH;
      return { x, y, sev, day: item.day ?? 0 };
    });

    // Sort left-to-right for smooth cubic path & area fill
    const sorted = [...pts].sort((a, b) => a.x - b.x);

    let lineD = '';
    if (sorted.length > 0) {
      lineD = `M ${sorted[0].x.toFixed(1)} ${sorted[0].y.toFixed(1)}`;
      for (let i = 0; i < sorted.length - 1; i++) {
        const p0 = sorted[i];
        const p1 = sorted[i + 1];
        const cx = (p0.x + p1.x) / 2;
        lineD += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
      }
    }

    const areaD =
      sorted.length > 0
        ? `${lineD} L ${sorted[sorted.length - 1].x.toFixed(1)} ${H - bottomPad} L ${sorted[0].x.toFixed(1)} ${H - bottomPad} Z`
        : '';

    const startIdx =
      crossingStartDay !== null
        ? week.findIndex((w) => w.day === crossingStartDay)
        : -1;
    const endIdx =
      crossingEndDay !== null
        ? week.findIndex((w) => w.day === crossingEndDay)
        : -1;

    let band: { x: number; width: number } | null = null;
    if (startIdx >= 0 && endIdx >= startIdx) {
      const width = ((endIdx - startIdx + 1) / n) * W;
      const x = isRtl ? ((n - 1 - endIdx) / n) * W : (startIdx / n) * W;
      band = { x, width };
    }

    return { W, H, bottomPad, pts, lineD, areaD, band };
  }, [week, crossingStartDay, crossingEndDay, isRtl]);

  const activeItem =
    week.find((w) => w.day === selectedDay) ??
    week.find((w) => w.day === todayDay) ??
    null;

  return (
    <section className="surface rounded-lg overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#242933] px-4 py-3 sm:px-5">
        <div className="flex items-baseline gap-2.5">
          <h3 className="text-sm font-semibold text-[#f1f3f5]">
            {t(lang, 'severityTimeline')}
          </h3>
          <span dir="ltr" className="text-xs text-[#7d8590] num">
            Dec {week[0]?.day} – Dec {week[week.length - 1]?.day}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-[#8b949e]">
          {crossingStartDay !== null && crossingEndDay !== null && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 bg-[#d97736]/25 border border-[#d97736]/50 inline-block" />
              {t(lang, 'crossingWindow')}{' '}
              <span dir="ltr" className="num">
                (Dec {crossingStartDay}–{crossingEndDay})
              </span>
            </span>
          )}
          {storm?.peak?.length ? (
            <span className="inline-flex items-center gap-1.5 text-[#e6e9ee]">
              <span className="h-2 w-2 rounded-full bg-[#d94848] inline-block" />
              {t(lang, 'peak')}{' '}
              <span dir="ltr" className="num">
                Dec {storm.peak.join('–')}
              </span>
            </span>
          ) : null}
        </div>
      </div>

      {/* Desktop Horizontal Timeline */}
      <div className="hidden md:block px-4 pt-4 pb-5 sm:px-5">
        <div className="relative">
          <div dir="ltr">
            <svg
              viewBox={`0 0 ${svgMetrics.W} ${svgMetrics.H}`}
            className="w-full h-[86px] block overflow-visible"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="sevFill" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#d97736" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#d97736" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {svgMetrics.band && (
              <rect
                x={svgMetrics.band.x}
                y={0}
                width={svgMetrics.band.width}
                height={svgMetrics.H - svgMetrics.bottomPad}
                fill="rgba(217, 119, 54, 0.08)"
              />
            )}

            <line
              x1={0}
              y1={svgMetrics.H - svgMetrics.bottomPad}
              x2={svgMetrics.W}
              y2={svgMetrics.H - svgMetrics.bottomPad}
              stroke="#242933"
              strokeWidth={1}
            />

            {svgMetrics.areaD && <path d={svgMetrics.areaD} fill="url(#sevFill)" />}
            {svgMetrics.lineD && (
              <path d={svgMetrics.lineD} fill="none" stroke="#8b949e" strokeWidth={1.6} />
            )}

            {svgMetrics.pts.map((pt) => {
              const isSelected = pt.day === selectedDay;
              const col = severityColor(pt.sev).hex;
              return (
                <g key={pt.day}>
                  <line
                    x1={pt.x}
                    y1={pt.y}
                    x2={pt.x}
                    y2={svgMetrics.H - svgMetrics.bottomPad}
                    stroke={isSelected ? '#e6e9ee' : '#2a303c'}
                    strokeWidth={isSelected ? 1.5 : 1}
                    strokeDasharray={isSelected ? undefined : '2 2'}
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected ? 4.5 : 3.5}
                    fill={col}
                    stroke="#13161b"
                    strokeWidth={1.5}
                  />
                </g>
              );
            })}
            </svg>
          </div>

          {/* Horizontal Spine + Day Columns (flows RTL automatically in DV mode) */}
          <div className="relative mt-1">
            <div className="absolute inset-x-0 top-[9px] h-px bg-[#2a303c]" />

            <div
              className="grid relative"
              style={{ gridTemplateColumns: `repeat(${week.length}, minmax(0, 1fr))` }}
            >
              {week.map((item) => {
                const day = item.day ?? 0;
                const sev = item.severity ?? 0;
                const colors = severityColor(sev);
                const isPeak = peakSet.has(day);
                const isSelected = selectedDay === day;
                const hasTrack = trackDays.has(day);
                const isCurrent = todayDay === day;

                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => hasTrack && onSelectDay(day)}
                    className={`group flex flex-col items-center text-center px-2 pt-0.5 pb-1 transition ${
                      hasTrack ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <span
                      className={`relative z-10 flex items-center justify-center rounded-full transition ${
                        isSelected
                          ? 'h-4 w-4 ring-2 ring-[#f1f3f5] ring-offset-2 ring-offset-[#13161b]'
                          : isPeak
                            ? 'h-3.5 w-3.5 ring-2 ring-[#d94848]/40 ring-offset-2 ring-offset-[#13161b]'
                            : 'h-3 w-3 mt-0.5 group-hover:scale-110'
                      } ${colors.dot}`}
                    />

                    <div className="mt-2.5 flex items-baseline gap-1.5">
                      <span
                        dir="ltr"
                        className={`text-xs font-semibold num ${
                          isSelected ? 'text-white' : 'text-[#d0d7de]'
                        }`}
                      >
                        Dec {day}
                      </span>
                      <span className={`text-[11px] font-medium num ${colors.text}`}>{sev}</span>
                    </div>

                    <div
                      className={`text-[11px] mt-0.5 ${
                        isRtl ? 'font-dv text-[#9aa4b2]' : 'text-[#7d8590]'
                      }`}
                    >
                      {isRtl ? item.weekday_dv || item.weekday_en : item.weekday_en}
                      {isCurrent && (
                        <span className="ms-1 text-[10px] text-[#58a6ff]">
                          · {t(lang, 'today')}
                        </span>
                      )}
                    </div>

                    <p
                      className={`mt-2 leading-snug ${
                        isRtl && item.label_dv
                          ? 'font-dv text-[12px] text-[#c9d1d9]'
                          : 'text-[11px] text-[#9aa4b2] group-hover:text-[#d0d7de]'
                      }`}
                    >
                      {convertTextUnits(
                        isRtl ? item.label_dv || item.label_en : item.label_en,
                        speedUnit,
                      )}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Vertical Timeline (flips rail to right side in RTL via logical properties) */}
      <div className="md:hidden px-4 py-4">
        <ol className="relative border-s border-[#2a303c] ms-2 space-y-4">
          {week.map((item) => {
            const day = item.day ?? 0;
            const sev = item.severity ?? 0;
            const colors = severityColor(sev);
            const isPeak = peakSet.has(day);
            const isSelected = selectedDay === day;
            const hasTrack = trackDays.has(day);
            const isCurrent = todayDay === day;

            return (
              <li key={day} className="ps-5 relative">
                <span
                  className={`absolute -start-[6.5px] top-1.5 h-3 w-3 rounded-full border-2 border-[#13161b] ${colors.dot} ${
                    isSelected ? 'ring-2 ring-white/80' : ''
                  }`}
                />
                <button
                  type="button"
                  onClick={() => hasTrack && onSelectDay(day)}
                  className={`w-full text-start block ${
                    hasTrack ? 'cursor-pointer' : 'cursor-default'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <span dir="ltr" className="text-xs font-semibold text-white num">
                        Dec {day}
                      </span>
                      <span
                        className={
                          isRtl ? 'font-dv text-xs text-[#8b949e]' : 'text-xs text-[#8b949e]'
                        }
                      >
                        {isRtl ? item.weekday_dv || item.weekday_en : item.weekday_en}
                      </span>
                      {isCurrent && (
                        <span className="text-[11px] text-[#58a6ff]">{t(lang, 'today')}</span>
                      )}
                      {isPeak && (
                        <span className="text-[11px] font-medium text-[#f07171]">
                          {t(lang, 'peak')}
                        </span>
                      )}
                    </div>
                    <span dir="ltr" className={`text-xs font-semibold num ${colors.text}`}>
                      {sev}/100
                    </span>
                  </div>

                  <p
                    className={`mt-1 ${
                      isRtl && item.label_dv
                        ? 'font-dv text-sm text-[#d0d7de]'
                        : 'text-xs text-[#adb6c2]'
                    }`}
                  >
                    {convertTextUnits(
                      isRtl ? item.label_dv || item.label_en : item.label_en,
                      speedUnit,
                    )}
                  </p>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Selected Day IMD Note */}
      {activeItem && storm?.day_notes?.[String(activeItem.day)] && (
        <div className="border-t border-[#242933] bg-[#0f1217] px-4 py-2.5 sm:px-5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[#8b949e] shrink-0">
            {t(lang, 'imdNote')} · <span dir="ltr" className="num">Dec {activeItem.day}</span>
          </span>
          <p
            className={
              isRtl && storm.day_notes[String(activeItem.day)].dv
                ? 'font-dv text-sm text-[#e6e9ee]'
                : 'text-[#d0d7de]'
            }
          >
            {convertTextUnits(
              isRtl
                ? storm.day_notes[String(activeItem.day)].dv ||
                    storm.day_notes[String(activeItem.day)].en
                : storm.day_notes[String(activeItem.day)].en ||
                    storm.day_notes[String(activeItem.day)].dv,
              speedUnit,
            )}
          </p>
        </div>
      )}
    </section>
  );
});
