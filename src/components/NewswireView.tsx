import { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Search,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { LangMode, NewsItem, SourceStatus, TweetItem } from '../types/api';
import {
  formatMvtTime,
  formatRelativeTime,
  isThaanaText,
} from '../utils/format';
import { t } from '../utils/i18n';

export function NewsCard({
  item,
  lang = 'en',
  onInspect,
}: {
  item: NewsItem;
  lang?: LangMode;
  onInspect?: (id: string) => void;
}) {
  const rtl = isThaanaText(item.title, item.language);

  return (
    <article className="group surface rounded-lg hover:border-[#343c4a] transition overflow-hidden flex flex-col">
      {item.image_url && (
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="relative block aspect-[16/9] bg-[#0c1016] overflow-hidden"
        >
          <img
            src={item.image_url}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLElement).style.display = 'none';
            }}
          />
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-[#0c1016] via-[#0c1016]/70 to-transparent"
          />
          <span
            dir={rtl ? 'rtl' : 'ltr'}
            className={`absolute inset-x-0 bottom-0 block p-3.5 break-words group-hover:text-white transition ${
              rtl
                ? 'font-dv text-[24px] font-semibold leading-snug text-[#f2f5f9] text-right'
                : 'font-sans text-[21px] font-semibold leading-snug text-[#f2f5f9] text-left'
            }`}
          >
            {item.title}
          </span>
        </a>
      )}

      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2 min-w-0">
        {!item.image_url && (
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            dir={rtl ? 'rtl' : 'ltr'}
            className={`block break-words group-hover:text-white transition ${
              rtl
                ? 'font-dv text-[24px] font-semibold leading-snug text-[#e6e9ee] text-right'
                : 'font-sans text-[21px] font-semibold leading-snug text-[#e6e9ee] text-left'
            }`}
          >
            {item.title}
          </a>
        )}

        <div className="flex items-center justify-between gap-2 text-[11px] text-[#7d8590]">
          <span className="font-medium text-[#c9d1d9] font-sans">{item.source_name}</span>
          <span
            dir="ltr"
            className="num"
            title={formatMvtTime(item.published_at, { withDate: true }) + ' MVT'}
          >
            {formatRelativeTime(item.published_at)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-[#6e7681]">
          <div className="flex items-center gap-3">
            {onInspect && (
              <button
                type="button"
                onClick={() => onInspect(item.id)}
                className="text-[#8b949e] hover:text-[#e6e9ee] transition cursor-pointer"
              >
                {t(lang, 'details')}
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

interface TextSegment {
  text: string;
  isDv: boolean;
}

// Split bilingual tweet text into clean paragraphs, separating Thaana (Faruma RTL)
// and English (IBM Plex Sans LTR) so mixed tweets never render English in Faruma.
function splitTweetParagraphs(raw: string): TextSegment[] {
  const paragraphs = raw.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const segments: TextSegment[] = [];

  for (const para of paragraphs) {
    const lines = para.split('\n');
    let currentLines: string[] = [];
    let currentDv: boolean | null = null;

    for (const line of lines) {
      const hasThaana = /[\u0780-\u07BF]/.test(line);
      const hasLatin = /[A-Za-z]/.test(line);
      // Neutral lines (dates, numbers, emojis) inherit the active paragraph script
      const lineDv: boolean | null = hasThaana ? true : hasLatin ? false : null;

      if (currentDv === null) {
        currentDv = lineDv ?? false;
        currentLines.push(line);
      } else if (lineDv === null || lineDv === currentDv) {
        currentLines.push(line);
      } else {
        segments.push({ text: currentLines.join('\n'), isDv: currentDv });
        currentLines = [line];
        currentDv = lineDv;
      }
    }

    if (currentLines.length > 0) {
      segments.push({ text: currentLines.join('\n'), isDv: currentDv ?? false });
    }
  }

  return segments;
}

export function TweetCard({
  tweet,
  onOpenImage,
  lang = 'en',
  className = '',
}: {
  tweet: TweetItem;
  onOpenImage?: (images: string[], index: number) => void;
  lang?: LangMode;
  className?: string;
}) {
  const photos = tweet.media.filter((m) => m.url || m.thumbnail_url);
  const fallbackImg = !photos.length && tweet.image_url ? [tweet.image_url] : [];
  const imageUrls = [
    ...photos.map((m) => m.url || m.thumbnail_url || '').filter(Boolean),
    ...fallbackImg,
  ];

  const cleanText = tweet.text.replace(/https:\/\/t\.co\/\w+/g, '').trim();
  const segments = splitTweetParagraphs(cleanText || tweet.text);
  const accountName = tweet.display_name || `@${tweet.username}`;
  const [imgIndex, setImgIndex] = useState(0);
  const safeImgIndex = Math.min(imgIndex, Math.max(0, imageUrls.length - 1));
  const [expanded, setExpanded] = useState(false);

  const openModal = () => setExpanded(true);

  return (
    <>
      <article
        onClick={openModal}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openModal();
          }
        }}
        className={`surface rounded-lg p-3.5 space-y-2.5 cursor-pointer flex flex-col ${className}`}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 text-[11px] text-[#7d8590]">
          <span className="font-medium text-[#c9d1d9] font-sans">{accountName}</span>
          <span
            dir="ltr"
            className="num"
            title={formatMvtTime(tweet.published_at, { withDate: true }) + ' MVT'}
          >
            {formatRelativeTime(tweet.published_at)}
          </span>
        </div>

        <div className="shrink-0 whitespace-pre-line break-words line-clamp-4">
          {segments.map((seg, idx) => (
            <span
              key={idx}
              dir={seg.isDv ? 'rtl' : 'ltr'}
              className={
                seg.isDv
                  ? 'font-dv text-[15px] text-[#e6e9ee]'
                  : 'font-sans text-[13px] leading-relaxed text-[#d0d7de]'
              }
            >
              {seg.text}
              {idx < segments.length - 1 ? '\n\n' : ''}
            </span>
          ))}
        </div>

        {imageUrls.length > 0 && (
          <div className="relative flex-1 min-h-64 overflow-hidden rounded border border-[#242933] bg-[#0c1016]">
            <img
              src={imageUrls[safeImgIndex]}
              alt="Official bulletin attachment"
              loading="lazy"
              className="h-full w-full object-cover cursor-zoom-in"
              onClick={(e) => {
                e.stopPropagation();
                onOpenImage?.(imageUrls, safeImgIndex);
              }}
            />
            {imageUrls.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setImgIndex((i) => (i - 1 + imageUrls.length) % imageUrls.length);
                  }}
                  aria-label={t(lang, 'previous')}
                  className="absolute start-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-1.5 text-white hover:bg-black/70 transition cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setImgIndex((i) => (i + 1) % imageUrls.length);
                  }}
                  aria-label={t(lang, 'next')}
                  className="absolute end-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-1.5 text-white hover:bg-black/70 transition cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4 rtl:rotate-180" />
                </button>
                <div className="absolute bottom-2 inset-x-0 flex justify-center gap-1.5 pointer-events-none">
                  {imageUrls.map((src, i) => (
                    <span
                      key={`${src}-${i}`}
                      className={`h-1.5 w-1.5 rounded-full ${
                        i === safeImgIndex ? 'bg-white' : 'bg-white/40'
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </article>

      {expanded && (
        <TweetModal
          accountName={accountName}
          segments={segments}
          imageUrls={imageUrls}
          url={tweet.url}
          lang={lang}
          onOpenImage={onOpenImage}
          onClose={() => setExpanded(false)}
        />
      )}
    </>
  );
}

function TweetModal({
  accountName,
  segments,
  imageUrls,
  url,
  lang,
  onOpenImage,
  onClose,
}: {
  accountName: string;
  segments: TextSegment[];
  imageUrls: string[];
  url: string;
  lang: LangMode;
  onOpenImage?: (images: string[], index: number) => void;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="surface w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 flex items-center justify-between border-b border-[#242933] bg-[#13161b] px-4 py-3">
          <span className="text-xs font-medium text-[#c9d1d9] font-sans">{accountName}</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#7d8590] hover:bg-[#1f242e] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <div className="space-y-2">
            {segments.map((seg, idx) => (
              <p
                key={idx}
                dir={seg.isDv ? 'rtl' : 'ltr'}
                className={`whitespace-pre-line break-words ${
                  seg.isDv
                    ? 'font-dv text-[16px] text-[#e6e9ee] text-right'
                    : 'font-sans text-[14px] leading-relaxed text-[#d0d7de] text-left'
                }`}
              >
                {seg.text}
              </p>
            ))}
          </div>

          {imageUrls.length > 0 && (
            <div className="space-y-2">
              {imageUrls.map((src, i) => (
                <button
                  key={`${src}-${i}`}
                  type="button"
                  onClick={() => onOpenImage?.(imageUrls, i)}
                  className="block w-full overflow-hidden rounded border border-[#242933] bg-[#0c1016] cursor-zoom-in"
                >
                  <img
                    src={src}
                    alt="Official bulletin attachment"
                    loading="lazy"
                    className="w-full object-contain"
                  />
                </button>
              ))}
            </div>
          )}

          <div className="flex justify-end border-t border-[#242933] pt-3">
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded bg-[#f1f3f5] px-3.5 py-2 text-xs font-semibold text-[#0d0f12] hover:bg-white transition"
            >
              {t(lang, 'openOriginal')} <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

function subTabClass(active: boolean): string {
  return `shrink-0 whitespace-nowrap px-3 py-2.5 text-xs transition cursor-pointer border-b-2 -mb-px ${
    active
      ? 'border-[#f1f3f5] text-white font-semibold'
      : 'border-transparent text-[#8b949e] hover:text-[#d0d7de]'
  }`;
}

interface NewswireViewProps {
  sources: SourceStatus[];
  lang: LangMode;
  initialSubTab?: 'news' | 'tweets';
  onOpenImage: (images: string[], index: number) => void;
}

export function NewswireView({
  sources,
  lang,
  initialSubTab = 'news',
  onOpenImage,
}: NewswireViewProps) {
  const [subTab, setSubTab] = useState<'news' | 'tweets'>(initialSubTab);
  const [query, setQuery] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('');
  const [langFilter, setLangFilter] = useState<string>('');
  const [includeAll, setIncludeAll] = useState<boolean>(false);
  const [tweetHandleFilter, setTweetHandleFilter] = useState<string>('all');

  const [newsItems, setNewsItems] = useState<NewsItem[]>([]);
  const [newsCursor, setNewsCursor] = useState<string | null>(null);
  const [loadingNews, setLoadingNews] = useState(false);

  const [tweetItems, setTweetItems] = useState<TweetItem[]>([]);
  const [tweetCursor, setTweetCursor] = useState<string | null>(null);
  const [loadingTweets, setLoadingTweets] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [inspectedNews, setInspectedNews] = useState<NewsItem | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(query.trim()), 300);
    return () => clearTimeout(id);
  }, [query]);

  const fetchNews = useCallback(
    async (cursor: string | null, append: boolean) => {
      setLoadingNews(true);
      setError(null);
      try {
        const res = await api.getNews({
          limit: 30,
          cursor,
          source: sourceFilter || null,
          lang: langFilter || null,
          q: debouncedQ || null,
          all: includeAll,
        });
        setNewsItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setNewsCursor(res.next_cursor ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load news feed');
      } finally {
        setLoadingNews(false);
      }
    },
    [sourceFilter, langFilter, debouncedQ, includeAll],
  );

  const fetchTweets = useCallback(
    async (cursor: string | null, append: boolean) => {
      setLoadingTweets(true);
      setError(null);
      try {
        const res = await api.getTweets({
          limit: 30,
          cursor,
          lang: langFilter || null,
          q: debouncedQ || null,
          all: includeAll,
        });
        setTweetItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setTweetCursor(res.next_cursor ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load tweets');
      } finally {
        setLoadingTweets(false);
      }
    },
    [langFilter, debouncedQ, includeAll],
  );

  useEffect(() => {
    if (subTab === 'news') {
      fetchNews(null, false);
    } else {
      fetchTweets(null, false);
    }
  }, [subTab, fetchNews, fetchTweets]);

  const handleInspectNews = async (newsId: string) => {
    setInspectLoading(true);
    try {
      const detail = await api.getNewsItem(newsId);
      setInspectedNews(detail);
    } catch {
      const local = newsItems.find((n) => n.id === newsId) ?? null;
      setInspectedNews(local);
    } finally {
      setInspectLoading(false);
    }
  };

  const newsSources = sources.filter((s) => s.source !== 'twitter');
  const filteredTweets =
    tweetHandleFilter === 'all'
      ? tweetItems
      : tweetItems.filter(
          (tw) => tw.username.toLowerCase() === tweetHandleFilter.toLowerCase(),
        );

  return (
    <div className="space-y-4">
      <div className="surface rounded-lg overflow-hidden">
        {/* One tab per source: all outlets, official X, then each outlet */}
        <div className="border-b border-[#242933] px-3 sm:px-4 overflow-x-auto no-scrollbar">
          <div role="tablist" className="flex items-center gap-1 w-max">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'news' && sourceFilter === ''}
              onClick={() => {
                setSubTab('news');
                setSourceFilter('');
              }}
              className={subTabClass(subTab === 'news' && sourceFilter === '')}
            >
              {t(lang, 'all')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'tweets'}
              onClick={() => setSubTab('tweets')}
              className={subTabClass(subTab === 'tweets')}
            >
              {t(lang, 'officialX')} (@NDMAmv · @MetMaldives)
            </button>
            {newsSources.map((s) => {
              const active = subTab === 'news' && sourceFilter === s.source;
              return (
                <button
                  key={s.source}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSubTab('news');
                    setSourceFilter(s.source);
                  }}
                  className={`${subTabClass(active)} inline-flex items-baseline gap-1.5`}
                >
                  <span className="font-sans">{s.source_name}</span>
                  <span className={`num text-[11px] ${active ? 'text-[#9aa4b2]' : 'text-[#6e7681]'}`}>
                    {s.items}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-3.5 sm:p-4 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div className={`relative ${subTab === 'news' ? 'sm:col-span-9' : 'sm:col-span-6'}`}>
              <Search className="h-3.5 w-3.5 text-[#6e7681] absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  subTab === 'news' ? t(lang, 'searchNews') : t(lang, 'searchTweets')
                }
                className="w-full rounded border border-[#242933] bg-[#0f1217] ps-8 pe-8 py-2 text-xs text-[#e6e9ee] placeholder:text-[#6e7681] focus:border-[#58a6ff] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 text-[#6e7681] hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {subTab === 'tweets' && (
              <select
                aria-label="Filter by X account"
                value={tweetHandleFilter}
                onChange={(e) => setTweetHandleFilter(e.target.value)}
                className="sm:col-span-3 rounded border border-[#242933] bg-[#0f1217] px-2.5 py-2 text-xs text-[#d0d7de] focus:border-[#58a6ff] focus:outline-none"
              >
                <option value="all">{t(lang, 'allAccounts')}</option>
                <option value="NDMAmv">@NDMAmv</option>
                <option value="MetMaldives">@MetMaldives</option>
              </select>
            )}

            <select
              aria-label="Filter by language"
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value)}
              className="sm:col-span-3 rounded border border-[#242933] bg-[#0f1217] px-2.5 py-2 text-xs text-[#d0d7de] focus:border-[#58a6ff] focus:outline-none"
            >
              <option value="">{t(lang, 'allLanguages')}</option>
              <option value="en">English</option>
              <option value="dv">ދިވެހި</option>
            </select>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#8b949e] cursor-pointer">
            <input
              type="checkbox"
              checked={includeAll}
              onChange={(e) => setIncludeAll(e.target.checked)}
              className="accent-[#58a6ff]"
            />
            {t(lang, 'includeArchive')}
          </label>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#d94848]/40 bg-[#1c1315] p-3 text-xs text-[#f28b8b]">
          {error}
        </div>
      )}

      {subTab === 'news' ? (
        <div className="space-y-3">
          {loadingNews && newsItems.length === 0 ? (
            <div className="space-y-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-28 rounded-lg bg-[#13161b] border border-[#242933] animate-pulse"
                />
              ))}
            </div>
          ) : newsItems.length === 0 ? (
            <div className="surface rounded-lg p-8 text-center text-xs text-[#7d8590]">
              {t(lang, 'noNewsMatch')}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {newsItems.map((item) => (
                <NewsCard
                  key={item.id}
                  item={item}
                  lang={lang}
                  onInspect={handleInspectNews}
                />
              ))}
            </div>
          )}

          {newsCursor && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loadingNews}
                onClick={() => fetchNews(newsCursor, true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2a313e] bg-[#13161b] px-4 py-2 text-xs font-medium text-[#d0d7de] hover:border-[#4b5563] hover:text-white disabled:opacity-50 transition cursor-pointer"
              >
                <ChevronDown className="h-3.5 w-3.5" />
                {loadingNews ? t(lang, 'loading') : t(lang, 'loadOlderNews')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {loadingTweets && tweetItems.length === 0 ? (
            <div className="space-y-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-36 rounded-lg bg-[#13161b] border border-[#242933] animate-pulse"
                />
              ))}
            </div>
          ) : filteredTweets.length === 0 ? (
            <div className="surface rounded-lg p-8 text-center text-xs text-[#7d8590]">
              {t(lang, 'noTweetsMatch')}
            </div>
          ) : (
            <div className="columns-1 lg:columns-2 gap-3">
              {filteredTweets.map((tweet) => (
                <TweetCard
                  key={tweet.id}
                  tweet={tweet}
                  lang={lang}
                  onOpenImage={onOpenImage}
                  className="mb-3 break-inside-avoid"
                />
              ))}
            </div>
          )}

          {tweetCursor && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loadingTweets}
                onClick={() => fetchTweets(tweetCursor, true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2a313e] bg-[#13161b] px-4 py-2 text-xs font-medium text-[#d0d7de] hover:border-[#4b5563] hover:text-white disabled:opacity-50 transition cursor-pointer"
              >
                <ChevronDown className="h-3.5 w-3.5" />
                {loadingTweets ? t(lang, 'loading') : t(lang, 'loadOlderTweets')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Article Details Modal */}
      {(inspectedNews || inspectLoading) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setInspectedNews(null)}
        >
          <div
            className="surface w-full max-w-lg rounded-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#242933] px-4 py-3">
              <span className="text-xs font-medium text-[#9aa4b2] font-sans">
                {inspectedNews?.source_name || t(lang, 'details')}
              </span>
              <button
                type="button"
                onClick={() => setInspectedNews(null)}
                className="rounded p-1 text-[#7d8590] hover:bg-[#1f242e] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {inspectLoading && !inspectedNews ? (
              <div className="p-8 text-center text-xs text-[#7d8590]">
                {t(lang, 'loading')}
              </div>
            ) : (
              inspectedNews && (
                <div className="p-4 space-y-4">
                  {inspectedNews.image_url && (
                    <img
                      src={inspectedNews.image_url}
                      alt=""
                      className="w-full max-h-56 object-cover rounded border border-[#242933]"
                    />
                  )}
                  <h3
                    dir={isThaanaText(inspectedNews.title, inspectedNews.language) ? 'rtl' : 'ltr'}
                    className={
                      isThaanaText(inspectedNews.title, inspectedNews.language)
                        ? 'font-dv text-xl text-[#f1f3f5] text-right'
                        : 'font-sans text-base font-semibold text-[#f1f3f5] text-left'
                    }
                  >
                    {inspectedNews.title}
                  </h3>
                  <dl className="grid grid-cols-2 gap-px bg-[#242933] border border-[#242933] rounded overflow-hidden text-xs">
                    <div className="bg-[#0f1217] p-2.5">
                      <dt className="text-[#7d8590]">{t(lang, 'outlet')}</dt>
                      <dd className="text-[#e6e9ee] mt-0.5 font-sans">
                        {inspectedNews.source_name}
                      </dd>
                    </div>
                    <div className="bg-[#0f1217] p-2.5">
                      <dt className="text-[#7d8590]">{t(lang, 'published')}</dt>
                      <dd className="text-[#e6e9ee] mt-0.5">
                        <span dir="ltr" className="num">
                          {formatMvtTime(inspectedNews.published_at, { withDate: true })} MVT
                        </span>
                      </dd>
                    </div>
                  </dl>
                  <div className="flex justify-end">
                    <a
                      href={inspectedNews.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded bg-[#f1f3f5] px-3.5 py-2 text-xs font-semibold text-[#0d0f12] hover:bg-white transition"
                    >
                      {t(lang, 'openOriginal')} <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
