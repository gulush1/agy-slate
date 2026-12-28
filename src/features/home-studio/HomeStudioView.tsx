import { useEffect, useRef, useState } from 'preact/hooks';
import type { BridgeClient } from '../../core/bridge-client';
import { formatTokenCount } from '../../core/host-dom';
import { t, type ResolvedLang } from '../../shared/i18n';
import { clamp } from '../../shared/math';
import type { HomeDailyBucket, HomeUsageRollup } from '../../shared/protocol';

export interface HomeStudioViewProps {
  bridge: BridgeClient;
  lang?: ResolvedLang;
}

type StudioTab = 'overview' | 'models';
type RangeDays = 0 | 30 | 7;

interface TooltipState {
  shown: boolean;
  text: string;
  x: number;
  y: number;
}

const HEATMAP_CELLS = 26 * 7;
const CHART_DAYS = 30;
const DEFAULT_VISIBLE_MODELS = 6;
const RANGE_KEYS: ReadonlyArray<{ days: RangeDays; key: string }> = [
  { days: 0, key: 'home.all' },
  { days: 30, key: 'home.30d' },
  { days: 7, key: 'home.7d' },
];

const EMPTY_TIP: TooltipState = { shown: false, text: '', x: 0, y: 0 };
const CACHE_KEY_PREFIX = 'sv2:hs:';
const CACHE_STORES = ['localStorage', 'sessionStorage'] as const;
const MAX_RETRIES = 5;
const EMPTY_ROLLUP: HomeUsageRollup = {
  sessions: -1,
  messages: -1,
  totalTokens: -1,
  activeDays: -1,
  currentStreak: 0,
  longestStreak: 0,
  peakHour: null,
  favoriteModel: null,
  daily: [],
  models: [],
  updatedAt: 0,
};

function readCachedRollup(rangeDays: RangeDays): HomeUsageRollup | null {
  const key = `${CACHE_KEY_PREFIX}${rangeDays}`;
  for (const name of CACHE_STORES) {
    try {
      const raw = window[name].getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as HomeUsageRollup;
      if (
        parsed &&
        typeof parsed.sessions === 'number' &&
        typeof parsed.messages === 'number' &&
        typeof parsed.totalTokens === 'number' &&
        typeof parsed.currentStreak === 'number' &&
        typeof parsed.longestStreak === 'number' &&
        Array.isArray(parsed.daily) &&
        Array.isArray(parsed.models)
      ) {
        return parsed;
      }
    } catch {
      void 0;
    }
  }
  return null;
}

function writeCachedRollup(rangeDays: RangeDays, data: HomeUsageRollup): void {
  const key = `${CACHE_KEY_PREFIX}${rangeDays}`;
  let raw: string;
  try {
    raw = JSON.stringify(data);
  } catch {
    return;
  }
  for (const name of CACHE_STORES) {
    try {
      window[name].setItem(key, raw);
      return;
    } catch {
      if (name === 'localStorage') {
        try {
          window.localStorage.removeItem(key);
        } catch {
          void 0;
        }
      }
    }
  }
}

function formatCount(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  return Math.round(n).toLocaleString();
}

function formatSafeTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  return formatTokenCount(n);
}

function formatPeakHour(hour: number | null): string {
  if (hour === null || !Number.isFinite(hour) || hour < 0 || hour > 23) return '—';
  const h = Math.floor(hour);
  return `${h < 10 ? `0${h}` : `${h}`}:00`;
}

function formatShortDate(isoDay: string): string {
  if (isoDay.length >= 10) return isoDay.slice(5, 10);
  return isoDay;
}

function heatLevel(val: number, maxVal: number): string {
  if (val <= 0 || maxVal <= 0) return '0';
  const ratio = val / maxVal;
  if (ratio <= 0.15) return '1';
  if (ratio <= 0.35) return '2';
  if (ratio <= 0.6) return '3';
  if (ratio <= 0.82) return '4';
  return '5';
}

function buildHeatmapCells(daily: readonly HomeDailyBucket[]): HomeDailyBucket[] {
  const sliced = daily.slice(-HEATMAP_CELLS);
  if (sliced.length >= HEATMAP_CELLS) return sliced;
  const padded: HomeDailyBucket[] = [];
  const missing = HEATMAP_CELLS - sliced.length;
  for (let i = 0; i < missing; i += 1) {
    padded.push({ date: '', messages: 0, tokens: 0, sessions: 0 });
  }
  return padded.concat(sliced);
}

function formatBucketTip(bucket: HomeDailyBucket, lang: ResolvedLang): string {
  if (!bucket.date) return '';
  if (bucket.tokens <= 0 && bucket.messages <= 0) return `${bucket.date} · 0`;
  const parts: string[] = [bucket.date];
  if (bucket.messages > 0) {
    parts.push(`${formatCount(bucket.messages)} ${t(lang, 'home.messages').toLowerCase()}`);
  }
  if (bucket.tokens > 0) {
    parts.push(`${formatTokenCount(bucket.tokens)} ${t(lang, 'home.tokens').toLowerCase()}`);
  }
  return parts.join(' · ');
}

export function HomeStudioView({ bridge, lang = 'en' }: HomeStudioViewProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const reqSeqRef = useRef<number>(0);

  const [tab, setTab] = useState<StudioTab>('overview');
  const [rangeDays, setRangeDays] = useState<RangeDays>(0);
  const [rollup, setRollup] = useState<HomeUsageRollup | null>(() => readCachedRollup(0));
  const [loading, setLoading] = useState<boolean>(true);
  const [showAllModels, setShowAllModels] = useState<boolean>(false);
  const [tip, setTip] = useState<TooltipState>(EMPTY_TIP);

  useEffect(() => {
    let active = true;
    let retryTimer = 0;
    let settled = false;
    let inFlight = false;
    reqSeqRef.current += 1;
    const seq = reqSeqRef.current;
    const cached = readCachedRollup(rangeDays);
    if (cached) setRollup(cached);
    setLoading(true);
    setTip(EMPTY_TIP);

    const clearRetry = (): void => {
      if (retryTimer !== 0) {
        window.clearTimeout(retryTimer);
        retryTimer = 0;
      }
    };

    const retry = (attempt: number, isRefresh = false): void => {
      if (isRefresh) {
        settled = true;
        return;
      }
      if (attempt < MAX_RETRIES) {
        clearRetry();
        retryTimer = window.setTimeout(() => {
          retryTimer = 0;
          if (!active || seq !== reqSeqRef.current) return;
          load(attempt + 1);
        }, 1500 * (attempt + 1));
      } else {
        setLoading(false);
      }
    };

    const load = (attempt: number, isRefresh = false): void => {
      inFlight = true;
      void bridge.readUsageRollup({ rangeDays }).then(
        (res) => {
          inFlight = false;
          if (!active || seq !== reqSeqRef.current) return;
          if (res.ok && res.data) {
            setRollup(res.data);
            setLoading(false);
            writeCachedRollup(rangeDays, res.data);
            if (!isRefresh && Number.isFinite(res.data.updatedAt) && Date.now() - res.data.updatedAt > 15_000) {
              clearRetry();
              retryTimer = window.setTimeout(() => {
                retryTimer = 0;
                if (!active || seq !== reqSeqRef.current) return;
                settled = true;
                load(0, true);
              }, 1200);
            } else {
              clearRetry();
              settled = true;
            }
            return;
          }
          retry(attempt, isRefresh);
        },
        () => {
          inFlight = false;
          if (!active || seq !== reqSeqRef.current) return;
          retry(attempt, isRefresh);
        },
      );
    };

    const onFocus = (): void => {
      if (!active || settled || inFlight || retryTimer !== 0) return;
      load(0);
    };

    window.addEventListener('focus', onFocus);
    load(0);
    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
      clearRetry();
    };
  }, [bridge, rangeDays]);

  const hideTip = (): void => {
    setTip((prev) => (prev.shown ? EMPTY_TIP : prev));
  };

  const showTipForTarget = (target: HTMLElement, text: string): void => {
    const panel = panelRef.current;
    if (!panel || !text) {
      hideTip();
      return;
    }
    const pRect = panel.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    const tipWidth = tipRef.current?.offsetWidth ?? 140;
    const rawX = tRect.left - pRect.left + tRect.width / 2 - tipWidth / 2;
    const x = Math.round(clamp(rawX, 6, Math.max(6, pRect.width - tipWidth - 6)));
    const y = Math.round(Math.max(4, tRect.top - pRect.top - 28));
    setTip({ shown: true, text, x, y });
  };

  const switchTab = (next: StudioTab): void => {
    setTab(next);
    hideTip();
  };

  const switchRange = (next: RangeDays): void => {
    setRangeDays(next);
    hideTip();
  };

  const hasActivity =
    rollup !== null &&
    (rollup.sessions > 0 ||
      rollup.messages > 0 ||
      rollup.daily.some((d) => d.messages > 0 || d.tokens > 0 || d.sessions > 0));

  if (!loading && (rollup === null || (!hasActivity && rangeDays === 0))) {
    return null;
  }

  const isPlaceholder = rollup === null;
  const viewRollup = rollup ?? EMPTY_ROLLUP;
  const daily = viewRollup.daily;
  const heatCells = buildHeatmapCells(daily);
  const useTokensForHeat = heatCells.some((d) => d.tokens > 0);
  let heatMax = 0;
  for (const d of heatCells) {
    const v = useTokensForHeat ? d.tokens : d.messages;
    if (v > heatMax) heatMax = v;
  }

  const chartCells = daily.slice(-CHART_DAYS);
  const useTokensForChart = chartCells.some((d) => d.tokens > 0);
  let chartMax = 0;
  for (const d of chartCells) {
    const v = useTokensForChart ? d.tokens : d.messages;
    if (v > chartMax) chartMax = v;
  }
  const formatChartTick = useTokensForChart ? formatSafeTokens : formatCount;
  const chartFirst = chartCells[0]?.date ?? '';
  const chartMid = chartCells[Math.floor(chartCells.length / 2)]?.date ?? '';
  const chartLast = chartCells[chartCells.length - 1]?.date ?? '';

  const models = viewRollup.models;
  const visibleModels = showAllModels ? models : models.slice(0, DEFAULT_VISIBLE_MODELS);
  const hiddenModelCount = Math.max(0, models.length - DEFAULT_VISIBLE_MODELS);

  const onHeatHover = (event: MouseEvent): void => {
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('.sl-hs-cell') : null;
    if (!target) return;
    const text = target.getAttribute('data-tip') ?? '';
    showTipForTarget(target, text);
  };

  const onChartHover = (event: MouseEvent): void => {
    const target =
      event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('.sl-hs-chart-bar') : null;
    if (!target) return;
    const text = target.getAttribute('data-tip') ?? '';
    showTipForTarget(target, text);
  };

  const kpis: ReadonlyArray<{ label: string; value: string; title?: string }> = [
    { label: t(lang, 'home.sessions'), value: formatCount(viewRollup.sessions) },
    { label: t(lang, 'home.messages'), value: formatCount(viewRollup.messages) },
    {
      label: t(lang, 'home.tokens'),
      value: formatSafeTokens(viewRollup.totalTokens),
      title: isPlaceholder ? undefined : formatCount(viewRollup.totalTokens),
    },
    { label: t(lang, 'home.activeDays'), value: formatCount(viewRollup.activeDays) },
    { label: t(lang, 'home.streak'), value: isPlaceholder ? '—' : `${viewRollup.currentStreak}d` },
    { label: t(lang, 'home.longestStreak'), value: isPlaceholder ? '—' : `${viewRollup.longestStreak}d` },
    { label: t(lang, 'home.peakHour'), value: formatPeakHour(viewRollup.peakHour) },
    {
      label: t(lang, 'home.favoriteModel'),
      value: viewRollup.favoriteModel ?? '—',
      title: viewRollup.favoriteModel ?? undefined,
    },
  ];

  return (
    <div ref={panelRef} class="sl-hs-panel" aria-busy={isPlaceholder || undefined}>
      <div class="sl-hs-head">
        <div class="sl-hs-pills" role="tablist" aria-label={t(lang, 'home.overview')}>
          <button
            type="button"
            class="sl-hs-pill"
            role="tab"
            aria-selected={tab === 'overview'}
            data-active={tab === 'overview' ? '1' : '0'}
            onClick={() => switchTab('overview')}
          >
            {t(lang, 'home.overview')}
          </button>
          <button
            type="button"
            class="sl-hs-pill"
            role="tab"
            aria-selected={tab === 'models'}
            data-active={tab === 'models' ? '1' : '0'}
            onClick={() => switchTab('models')}
          >
            {t(lang, 'home.models')}
          </button>
        </div>
        <div class="sl-hs-pills" role="group" aria-label={t(lang, 'home.heatmapTitle')}>
          {RANGE_KEYS.map((opt) => (
            <button
              key={opt.days}
              type="button"
              class="sl-hs-pill"
              aria-pressed={rangeDays === opt.days}
              data-active={rangeDays === opt.days ? '1' : '0'}
              onClick={() => switchRange(opt.days)}
            >
              {t(lang, opt.key)}
            </button>
          ))}
        </div>
      </div>

      {tab === 'overview' ? (
        <>
          <div class="sl-hs-kpis">
            {kpis.map((item) => (
              <div key={item.label} class="sl-hs-kpi" title={item.title}>
                <span class="sl-hs-kpi-label">{item.label}</span>
                <span class="sl-hs-kpi-val">{item.value}</span>
              </div>
            ))}
          </div>
          <div
            class="sl-hs-heat"
            aria-label={t(lang, 'home.heatmapTitle')}
            onMouseOver={onHeatHover}
            onMouseLeave={hideTip}
          >
            {heatCells.map((bucket, idx) => {
              const value = useTokensForHeat ? bucket.tokens : bucket.messages;
              return (
                <div
                  key={bucket.date || `pad-${idx}`}
                  class="sl-hs-cell"
                  data-level={heatLevel(value, heatMax)}
                  data-tip={formatBucketTip(bucket, lang)}
                />
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div class="sl-hs-chart" aria-label={t(lang, 'home.models')}>
            <div class="sl-hs-chart-plot">
              <span class="sl-hs-chart-tick" style={{ bottom: '100%' }}>
                {chartMax > 0 ? formatChartTick(chartMax) : '0'}
              </span>
              <span class="sl-hs-chart-hline" style={{ bottom: '100%' }} />
              <span class="sl-hs-chart-tick" style={{ bottom: '50%' }}>
                {chartMax > 0 ? formatChartTick(chartMax / 2) : ''}
              </span>
              <span class="sl-hs-chart-hline" style={{ bottom: '50%' }} />
              <span class="sl-hs-chart-tick" style={{ bottom: '0%' }}>
                0
              </span>
              <div
                class="sl-hs-chart-bars"
                onMouseOver={onChartHover}
                onMouseLeave={hideTip}
              >
                {chartCells.map((bucket, idx) => {
                  const value = useTokensForChart ? bucket.tokens : bucket.messages;
                  const pct = chartMax > 0 && value > 0 ? Math.max(4, Math.round((value / chartMax) * 100)) : 0;
                  return (
                    <div
                      key={bucket.date || `bar-${idx}`}
                      class="sl-hs-chart-bar"
                      data-nonzero={value > 0 ? '1' : '0'}
                      data-tip={formatBucketTip(bucket, lang)}
                      style={{ height: value > 0 ? `${pct}%` : '2px' }}
                    />
                  );
                })}
              </div>
            </div>
            <div class="sl-hs-chart-axis">
              {chartFirst ? (
                <span class="sl-hs-chart-xlabel" style={{ left: '0%' }}>
                  {formatShortDate(chartFirst)}
                </span>
              ) : null}
              {chartMid && chartCells.length > 2 ? (
                <span
                  class="sl-hs-chart-xlabel"
                  style={{ left: '50%', transform: 'translateX(-50%)' }}
                >
                  {formatShortDate(chartMid)}
                </span>
              ) : null}
              {chartLast && chartCells.length > 1 ? (
                <span class="sl-hs-chart-xlabel" style={{ right: '0%' }}>
                  {formatShortDate(chartLast)}
                </span>
              ) : null}
            </div>
          </div>

          {models.length > 0 ? (
            <div class="sl-hs-models">
              {visibleModels.map((model) => {
                const sharePct = Math.round(clamp(model.share, 0, 1) * 100);
                const widthPct = model.share > 0 ? Math.max(2, sharePct) : 0;
                const metric =
                  model.tokens > 0
                    ? formatTokenCount(model.tokens)
                    : `${formatCount(model.sessions)}s`;
                return (
                  <div key={model.name} class="sl-hs-model" title={model.name}>
                    <div class="sl-hs-model-top">
                      <span class="sl-hs-model-name">{model.name}</span>
                      <span class="sl-hs-model-tokens">{metric}</span>
                      <span class="sl-hs-model-share">{`${sharePct}%`}</span>
                    </div>
                    <div class="sl-hs-model-track">
                      <span
                        class="sl-hs-model-fill"
                        data-brand={model.brand}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
              {hiddenModelCount > 0 ? (
                <div>
                  <button
                    type="button"
                    class="sl-hs-pill"
                    onClick={() => setShowAllModels((prev) => !prev)}
                  >
                    {showAllModels
                      ? t(lang, 'home.showLess')
                      : t(lang, 'home.showMore', { n: hiddenModelCount })}
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <span class="sl-hs-kpi-label">
              {loading ? '…' : t(lang, 'home.empty')}
            </span>
          )}
        </>
      )}

      <div
        ref={tipRef}
        class="sl-hs-tip"
        data-shown={tip.shown ? '1' : '0'}
        style={{ transform: `translate3d(${tip.x}px, ${tip.y}px, 0)` }}
      >
        {tip.text}
      </div>
    </div>
  );
}
