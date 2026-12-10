import type { LangMode } from '../types/api';
import type { AtollAlertGroup } from '../utils/atollAlerts';
import { alertLevelStyle } from '../utils/format';
import { t } from '../utils/i18n';
import { ATOLL_MAP_VIEWBOX } from '../utils/atollMap';

const MUTED_FILL = '#1a1f27';
const MUTED_STROKE = '#333b47';
const AFFECTED_STROKE = '#0f1217';
const SELECTED_STROKE = '#f1f3f5';

interface AtollAlertMapProps {
  groups: AtollAlertGroup[];
  lang: LangMode;
  selectedAtoll: string | null;
  onSelectAtoll: (code: string) => void;
  /** Number of active alerts, used when none of them maps to a known atoll */
  totalAlerts: number;
  /** Where the reader is, in map coordinates */
  userPoint?: [number, number] | null;
}

export function AtollAlertMap({
  groups,
  lang,
  selectedAtoll,
  onSelectAtoll,
  totalAlerts,
  userPoint,
}: AtollAlertMapProps) {
  const affected = groups.filter((group) => group.level !== null);
  const muted = groups.filter((group) => group.level === null);

  const label =
    affected.length === 0
      ? totalAlerts > 0
        ? t(lang, 'activeAlertsUnmapped')
        : t(lang, 'noActiveAlerts')
      : affected.length === groups.length
        ? `${t(lang, 'affectedAtolls')} · ${t(lang, 'nationwide')}`
        : `${t(lang, 'affectedAtolls')}: ${affected.map((group) => group.name).join(', ')}`;

  const renderAtoll = (group: AtollAlertGroup) => {
    const style = group.level ? alertLevelStyle(group.level) : null;
    const selected = selectedAtoll === group.code;
    const name = style
      ? `${group.name} — ${style.label}${
          group.alerts.length > 1 ? ` (${group.alerts.length})` : ''
        }`
      : `${group.name} — ${t(lang, 'notAffected')}`;

    return (
      <path
        key={group.code}
        d={group.d}
        role="button"
        tabIndex={0}
        aria-label={name}
        aria-haspopup="dialog"
        onClick={() => onSelectAtoll(group.code)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onSelectAtoll(group.code);
          }
        }}
        fill={style ? style.hex : selected ? '#232a34' : MUTED_FILL}
        fillOpacity={style ? 0.92 : 1}
        stroke={selected ? SELECTED_STROKE : style ? AFFECTED_STROKE : MUTED_STROKE}
        strokeWidth={selected ? 2.5 : style ? 1.5 : 1}
        strokeLinejoin="round"
        fillRule="evenodd"
        vectorEffect="non-scaling-stroke"
        className="cursor-pointer transition-[filter] duration-150 hover:brightness-125 focus:outline-none focus-visible:stroke-white focus-visible:stroke-2"
      >
        <title>{name}</title>
      </path>
    );
  };

  return (
    <svg
      viewBox={ATOLL_MAP_VIEWBOX}
      className="w-full h-auto"
      role="group"
      aria-label={label}
      preserveAspectRatio="xMidYMid meet"
    >
      {muted.map(renderAtoll)}
      {affected.map(renderAtoll)}
      {userPoint && (
        <g pointerEvents="none" aria-hidden="true">
          <circle cx={userPoint[0]} cy={userPoint[1]} r={22} fill="#38bdf8" fillOpacity={0.25} />
          <circle
            cx={userPoint[0]}
            cy={userPoint[1]}
            r={9}
            fill="#38bdf8"
            stroke="#0f1217"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        </g>
      )}
    </svg>
  );
}
