import { Phone, X } from 'lucide-react';
import type { Hotline, LangMode } from '../types/api';
import { t } from '../utils/i18n';

interface HotlinesModalProps {
  open: boolean;
  onClose: () => void;
  hotlines: Hotline[];
  lang: LangMode;
}

const PRIORITY_NUMBERS = new Set(['115', '119', '118', '102', '191']);

export function HotlinesModal({ open, onClose, hotlines, lang }: HotlinesModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="surface w-full sm:max-w-md rounded-t-xl sm:rounded-lg overflow-hidden max-h-[82vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#242933] px-4 py-3.5">
          <h2 className="text-sm font-semibold text-[#f1f3f5]">
            {t(lang, 'emergencyHotlines')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#7d8590] hover:bg-[#1f242e] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto divide-y divide-[#1f242e]">
          {hotlines.map((h) => {
            const isPriority = PRIORITY_NUMBERS.has(h.number.trim());
            return (
              <a
                key={`${h.name}-${h.number}`}
                href={`tel:${h.number.replace(/\s+/g, '')}`}
                className="flex items-center justify-between px-4 py-3 hover:bg-[#171b22] transition"
              >
                <div>
                  <div
                    className={`text-xs font-sans ${
                      isPriority ? 'text-[#f07171] font-medium' : 'text-[#9aa4b2]'
                    }`}
                  >
                    {h.name}
                  </div>
                  <div className="text-base font-semibold text-[#f1f3f5]">
                    <span dir="ltr" className="num">
                      {h.number}
                    </span>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded border border-[#2a313e] bg-[#0f1217] px-3 py-1.5 text-xs font-medium text-[#d0d7de]">
                  <Phone className="h-3 w-3" /> {t(lang, 'dial')}
                </span>
              </a>
            );
          })}
        </div>
      </div>
    </div>
  );
}
