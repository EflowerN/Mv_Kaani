import { useState } from 'react';
import { ExternalLink, HeartHandshake, X } from 'lucide-react';
import type { LangMode, VolunteerItem } from '../types/api';
import { t } from '../utils/i18n';

// Remember that the user closed the banner so it stays hidden across visits
const DISMISS_KEY = 'mv-kaani-volunteer-banner-dismissed';

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDismissed() {
  try {
    localStorage.setItem(DISMISS_KEY, '1');
  } catch {
    // ignore quota / private-mode storage failures
  }
}

interface VolunteerBannerProps {
  volunteers: VolunteerItem[];
  lang: LangMode;
  onViewAll: () => void;
}

export function VolunteerBanner({ volunteers, lang, onViewAll }: VolunteerBannerProps) {
  const [dismissed, setDismissed] = useState(readDismissed);

  if (!volunteers.length || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    writeDismissed();
  };

  return (
    <section
      role="button"
      tabIndex={0}
      onClick={onViewAll}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onViewAll();
        }
      }}
      className="surface rounded-lg border-s-2 border-s-[#58a6ff] hover:border-[#343c4a] hover:border-s-[#58a6ff] transition cursor-pointer px-4 py-3.5 sm:px-5 space-y-2.5"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <HeartHandshake className="h-4 w-4 text-[#58a6ff] shrink-0 mt-0.5" />
        <div className="space-y-0.5 min-w-0">
          <h2 className="text-sm font-semibold text-[#f1f3f5]">
            {t(lang, 'volunteerBannerTitle')}
          </h2>
          <p className="text-xs text-[#9aa4b2]">{t(lang, 'volunteerBannerBody')}</p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            dismiss();
          }}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label="Dismiss"
          className="ms-auto -me-1 -mt-1 shrink-0 rounded p-1 text-[#7d8590] hover:bg-[#1b2029] hover:text-white transition cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick direct registration links */}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {volunteers.map((v) => (
          <a
            key={v.id}
            href={v.url}
            target="_blank"
            rel="noopener noreferrer"
            dir="ltr"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1.5 rounded border border-[#242933] bg-[#0f1217] px-2.5 py-1 text-[11px] font-sans font-medium text-[#c9d1d9] hover:border-[#4b5563] hover:text-white transition"
          >
            <span>{v.name}</span>
            <ExternalLink className="h-3 w-3 text-[#7d8590]" />
          </a>
        ))}
      </div>
    </section>
  );
}
