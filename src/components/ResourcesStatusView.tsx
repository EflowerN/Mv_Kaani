import { useState } from 'react';
import { Check, Copy, ExternalLink, HeartHandshake, Phone, Send } from 'lucide-react';
import type { Hotline, LangMode, Sim, SourceStatus, VolunteerItem } from '../types/api';
import { formatRelativeTime } from '../utils/format';
import { t } from '../utils/i18n';

interface ResourcesStatusViewProps {
  hotlines: Hotline[];
  sims: Sim[];
  volunteers: VolunteerItem[];
  sources: SourceStatus[];
  lang: LangMode;
}

// A feed that hasn't succeeded in this long is considered stalled
const SOURCE_STALE_MS = 30 * 60 * 1000;

// last_error persists after recovery, so only flag an error newer than the last success
function sourceHealth(s: SourceStatus): 'ok' | 'stale' | 'error' {
  const okAt = s.last_ok_at ? Date.parse(s.last_ok_at) : NaN;
  const errAt = s.last_error_at ? Date.parse(s.last_error_at) : NaN;
  if (!Number.isNaN(errAt) && (Number.isNaN(okAt) || errAt > okAt)) return 'error';
  if (Number.isNaN(okAt) || Date.now() - okAt > SOURCE_STALE_MS) return 'stale';
  return 'ok';
}

const PRIORITY_NUMBERS = new Set(['115', '119', '118', '102', '191']);

function formatCategory(cat: string | null): string {
  if (!cat) return '';
  if (cat.toLowerCase() === 'ngo') return 'NGO';
  return cat
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

export function ResourcesStatusView({
  hotlines,
  sims,
  volunteers,
  sources,
  lang,
}: ResourcesStatusViewProps) {
  const [copiedNum, setCopiedNum] = useState<string | null>(null);

  const emergencyLines = hotlines.filter((h) => PRIORITY_NUMBERS.has(h.number.trim()));
  const utilityLines = hotlines.filter((h) => !PRIORITY_NUMBERS.has(h.number.trim()));

  const copyNum = (num: string) => {
    navigator.clipboard?.writeText(num);
    setCopiedNum(num);
    setTimeout(() => setCopiedNum(null), 1500);
  };

  return (
    <div className="space-y-6">
      {/* 1. Emergency Hotlines */}
      <section className="surface rounded-lg overflow-hidden">
        <div className="border-b border-[#242933] px-4 py-3 sm:px-5 flex items-baseline justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#f1f3f5]">
              {t(lang, 'emergencyHotlines')}
            </h2>
            <p className="text-xs text-[#7d8590]">{t(lang, 'tapToCall')}</p>
          </div>
          <span className="text-xs text-[#7d8590]">
            <span className="num">{hotlines.length}</span> {t(lang, 'lines')}
          </span>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {emergencyLines.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
              {emergencyLines.map((h) => (
                <div
                  key={`${h.name}-${h.number}`}
                  className="rounded-md border border-[#d94848]/35 bg-[#1a1315] p-3 flex flex-col justify-between gap-2.5"
                >
                  <div>
                    <div className="text-xs text-[#d0d7de] font-sans">{h.name}</div>
                    <div className="text-2xl font-semibold text-white mt-0.5">
                      <span dir="ltr" className="num">
                        {h.number}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <a
                      href={`tel:${h.number.replace(/\s+/g, '')}`}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded bg-[#d94848]/20 border border-[#d94848]/40 px-2.5 py-1.5 text-xs font-medium text-[#f5b5b5] hover:bg-[#d94848]/30 transition"
                    >
                      <Phone className="h-3 w-3" /> {t(lang, 'call')}
                    </a>
                    <button
                      type="button"
                      onClick={() => copyNum(h.number)}
                      className="rounded border border-[#2a313e] bg-[#0f1217] p-1.5 text-[#8b949e] hover:text-white cursor-pointer"
                      title="Copy number"
                    >
                      {copiedNum === h.number ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {utilityLines.length > 0 && (
            <div className="divide-y divide-[#1f242e] border border-[#242933] rounded-md bg-[#0f1217]">
              {utilityLines.map((h) => (
                <div
                  key={`${h.name}-${h.number}`}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs text-[#c9d1d9] truncate font-sans">{h.name}</div>
                    <div className="text-sm font-semibold text-[#f1f3f5]">
                      <span dir="ltr" className="num">
                        {h.number}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={`tel:${h.number.replace(/\s+/g, '')}`}
                      className="inline-flex items-center gap-1 rounded border border-[#2a313e] bg-[#13161b] px-2.5 py-1.5 text-xs text-[#d0d7de] hover:border-[#4b5563] hover:text-white transition"
                    >
                      <Phone className="h-3 w-3" /> {t(lang, 'call')}
                    </a>
                    <button
                      type="button"
                      onClick={() => copyNum(h.number)}
                      className="rounded border border-[#242933] bg-[#13161b] p-1.5 text-[#7d8590] hover:text-white cursor-pointer"
                      title="Copy number"
                    >
                      {copiedNum === h.number ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 2. Volunteer & Relief Registration */}
      {volunteers.length > 0 && (
        <section id="volunteers-section" className="surface rounded-lg overflow-hidden scroll-mt-16">
          <div className="border-b border-[#242933] px-4 py-3 sm:px-5 flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#f1f3f5]">
                {t(lang, 'volunteerTitle')}
              </h2>
              <p className="text-xs text-[#7d8590]">{t(lang, 'volunteerSubtitle')}</p>
            </div>
            <span className="inline-flex items-baseline gap-1.5 text-xs text-[#7d8590] shrink-0">
              <span dir="ltr" className="num">
                {volunteers.length}
              </span>
              <span>{t(lang, 'programs')}</span>
            </span>
          </div>
          <div className="divide-y divide-[#1f242e]">
            {volunteers.map((v) => (
              <a
                key={v.id}
                href={v.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start justify-between gap-4 px-4 py-3.5 sm:px-5 hover:bg-[#171b22] transition group"
              >
                <div className="space-y-0.5 min-w-0 font-sans">
                  <div className="flex flex-wrap items-center gap-2">
                    <HeartHandshake className="h-3.5 w-3.5 text-[#58a6ff] shrink-0" />
                    <h3 className="text-sm font-medium text-[#f1f3f5] group-hover:text-white">
                      {v.name}
                    </h3>
                    {v.category && (
                      <span className="rounded border border-[#242933] bg-[#0f1217] px-1.5 py-0.5 text-[10px] text-[#8b949e]">
                        {formatCategory(v.category)}
                      </span>
                    )}
                  </div>
                  {v.description && (
                    <p className="text-xs text-[#8b949e] leading-relaxed">{v.description}</p>
                  )}
                </div>
                <ExternalLink className="h-4 w-4 text-[#6e7681] group-hover:text-[#d0d7de] shrink-0 mt-0.5" />
              </a>
            ))}
          </div>
        </section>
      )}

      {/* 3. External Trackers & Simulations */}
      <section className="surface rounded-lg overflow-hidden">
        <div className="border-b border-[#242933] px-4 py-3 sm:px-5">
          <h2 className="text-sm font-semibold text-[#f1f3f5]">{t(lang, 'trackersTitle')}</h2>
          <p className="text-xs text-[#7d8590]">{t(lang, 'trackersSubtitle')}</p>
        </div>
        <div className="divide-y divide-[#1f242e]">
          <a
            href="https://t.me/mvkaani"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-start justify-between gap-4 px-4 py-3.5 sm:px-5 hover:bg-[#171b22] transition group"
          >
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2">
                <Send className="h-3.5 w-3.5 text-[#58a6ff] shrink-0" />
                <h3 className="text-sm font-medium text-[#f1f3f5] group-hover:text-white">
                  {t(lang, 'telegramChannel')}
                </h3>
                <span dir="ltr" className="text-[11px] text-[#7d8590] font-sans">
                  t.me/mvkaani
                </span>
              </div>
              <p className="text-xs text-[#8b949e] leading-relaxed">
                {t(lang, 'telegramDesc')}
              </p>
            </div>
            <ExternalLink className="h-4 w-4 text-[#6e7681] group-hover:text-[#d0d7de] shrink-0 mt-0.5" />
          </a>

          {sims.map((sim) => (
            <a
              key={sim.id}
              href={sim.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-start justify-between gap-4 px-4 py-3.5 sm:px-5 hover:bg-[#171b22] transition group"
            >
              <div className="space-y-0.5 min-w-0 font-sans">
                <div className="flex items-baseline gap-2">
                  <h3 className="text-sm font-medium text-[#f1f3f5] group-hover:text-white">
                    {sim.name}
                  </h3>
                  {sim.category && (
                    <span className="text-[11px] text-[#7d8590] capitalize">{sim.category}</span>
                  )}
                </div>
                {sim.description && (
                  <p className="text-xs text-[#8b949e] leading-relaxed">{sim.description}</p>
                )}
              </div>
              <ExternalLink className="h-4 w-4 text-[#6e7681] group-hover:text-[#d0d7de] shrink-0 mt-0.5" />
            </a>
          ))}
        </div>
      </section>

      {/* 3. Sources (minimal dot status) */}
      {sources.length > 0 && (
        <section className="surface rounded-lg overflow-hidden">
          <div className="border-b border-[#242933] px-4 py-3 sm:px-5 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-[#f1f3f5]">{t(lang, 'sourcesTitle')}</h2>
            <span className="text-xs text-[#7d8590]">
              <span className="num">{sources.length}</span> {t(lang, 'feeds')}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-px bg-[#20252f]">
            {sources.map((s) => {
              const health = sourceHealth(s);
              return (
                <div
                  key={s.source}
                  className="bg-[#13161b] px-3.5 py-2.5 min-w-0"
                  title={
                    health === 'error'
                      ? s.last_error || 'Error'
                      : `${s.source_name} · ${s.last_new_items} new on last poll`
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          health === 'error'
                            ? 'bg-[#d94848]'
                            : health === 'stale'
                              ? 'bg-[#d9a336]'
                              : 'bg-emerald-500'
                        }`}
                      />
                      <span className="text-xs text-[#d0d7de] truncate font-sans">
                        {s.source_name}
                      </span>
                    </div>
                    <span className="num text-[11px] text-[#7d8590] shrink-0">{s.items}</span>
                  </div>
                  <div
                    dir="ltr"
                    className={`mt-0.5 ps-4 text-[11px] num truncate ${
                      health === 'error' ? 'text-[#e07a7a]' : 'text-[#6e7681]'
                    }`}
                  >
                    {formatRelativeTime(health === 'error' ? s.last_error_at : s.last_ok_at)}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
