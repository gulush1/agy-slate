import { formatTokenCount } from '../../core/host-dom';
import { t, type ResolvedLang } from '../../shared/i18n';
import { clamp } from '../../shared/math';
import type {
  PulseBreakdownItem,
  PulseQuotaPool,
  PulseQuotaWindow,
  PulseSnapshot,
} from '../../shared/protocol';
import { Divider, MetaText, Popover, ProgressBar } from '../../ui/kit';
import type { Tone } from '../../ui/kit';
import { formatResetRelative } from './collector';

export interface PulsePopoverViewProps {
  snapshot: PulseSnapshot | null;
  loading: boolean;
  lang: ResolvedLang;
  compactNotice?: string | null;
  onCompact: () => void;
  onClose: () => void;
  anchor: DOMRect | null;
}

const POPOVER_WIDTH = 308;
const QUOTA_WARN_THRESHOLD = 0.25;
const QUOTA_DANGER_THRESHOLD = 0.1;

type SegKind = 'messages' | 'tools' | 'system' | 'free';

interface LegendRow {
  id: SegKind;
  label: string;
  tokens: number;
  pct: number;
}

function quotaTone(remaining: number | null): Tone {
  if (remaining === null) return 'neutral';
  if (remaining <= QUOTA_DANGER_THRESHOLD) return 'danger';
  if (remaining <= QUOTA_WARN_THRESHOLD) return 'warning';
  return 'success';
}

function effectiveRemaining(win: PulseQuotaWindow | null): number | null {
  if (!win || !win.available || win.disabled) return null;
  if (win.expired) return 1;
  if (win.remaining === null || !Number.isFinite(win.remaining)) return null;
  return clamp(win.remaining, 0, 1);
}

function formatPct(value: number | null): string {
  if (value === null) return '—';
  return `${Math.round(value * 100)}%`;
}

function formatWindowStats(win: PulseQuotaWindow | null, rem: number | null): string {
  const pct = formatPct(rem);
  const reset = win && !win.expired ? formatResetRelative(win.resetAt) : '';
  return reset ? `${pct} · ${reset}` : pct;
}

function formatWindowTitle(lang: ResolvedLang, win: PulseQuotaWindow | null): string | undefined {
  if (!win || win.expired) return undefined;
  const reset = formatResetRelative(win.resetAt);
  return reset ? t(lang, 'overview.resetIn', { time: reset }) : undefined;
}

function buildLegendRows(
  items: PulseBreakdownItem[],
  usedTokens: number,
  maxTokens: number,
  lang: ResolvedLang,
): LegendRow[] {
  let msgTokens = 0;
  let toolTokens = 0;
  let sysTokens = 0;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item || !Number.isFinite(item.tokens)) continue;
    const tokens = Math.max(0, item.tokens);
    if (item.id === 'tools') {
      toolTokens += tokens;
    } else if (item.id === 'system') {
      sysTokens += tokens;
    } else {
      msgTokens += tokens;
    }
  }
  if (msgTokens + toolTokens + sysTokens <= 0 && usedTokens > 0) {
    msgTokens = usedTokens;
  }
  const safeMax = Math.max(0, maxTokens);
  const freeTokens = Math.max(0, safeMax - (msgTokens + toolTokens + sysTokens));
  const toPct = (tokens: number): number =>
    safeMax > 0 ? clamp((tokens / safeMax) * 100, 0, 100) : 0;

  return [
    { id: 'messages', label: t(lang, 'overview.messages'), tokens: msgTokens, pct: toPct(msgTokens) },
    { id: 'tools', label: t(lang, 'overview.tools'), tokens: toolTokens, pct: toPct(toolTokens) },
    { id: 'system', label: t(lang, 'overview.system'), tokens: sysTokens, pct: toPct(sysTokens) },
    { id: 'free', label: t(lang, 'overview.free'), tokens: freeTokens, pct: toPct(freeTokens) },
  ];
}

function renderQuotaPool(pool: PulseQuotaPool, lang: ResolvedLang) {
  const fiveRem = effectiveRemaining(pool.fiveHour);
  const weekRem = effectiveRemaining(pool.weekly);
  const hasFive = fiveRem !== null;
  const hasWeek = weekRem !== null;
  const barRem = fiveRem ?? weekRem;
  const worstRem =
    hasFive && hasWeek ? Math.min(fiveRem, weekRem) : fiveRem ?? weekRem;
  const fiveHourLabel = t(lang, 'overview.fiveHour');
  const weeklyLabel = t(lang, 'overview.weekly');
  const topRight = hasFive
    ? `${fiveHourLabel} ${formatWindowStats(pool.fiveHour, fiveRem)}`
    : hasWeek
      ? `${weeklyLabel} ${formatWindowStats(pool.weekly, weekRem)}`
      : '—';
  const topTitle = hasFive
    ? formatWindowTitle(lang, pool.fiveHour)
    : hasWeek
      ? formatWindowTitle(lang, pool.weekly)
      : undefined;

  return (
    <div key={pool.id} class="sl-ctx-q-row">
      <div class="sl-ctx-q-top">
        <span class="sl-ctx-q-name-wrap">
          <span class="sl-ctx-dot" data-tone={quotaTone(worstRem)} aria-hidden="true" />
          <span class="sl-ctx-q-name">{pool.name}</span>
        </span>
        <span class="sl-ctx-q-meta" title={topTitle}>{topRight}</span>
      </div>
      {hasFive && hasWeek ? (
        <div class="sl-ctx-q-sub" title={formatWindowTitle(lang, pool.weekly)}>
          <span>{weeklyLabel}</span>
          <span>{formatWindowStats(pool.weekly, weekRem)}</span>
        </div>
      ) : null}
      {barRem !== null ? (
        <ProgressBar value={barRem * 100} tone={quotaTone(barRem)} />
      ) : null}
    </div>
  );
}

export function PulsePopoverView({
  snapshot,
  loading,
  lang,
  compactNotice,
  onCompact,
  onClose,
  anchor,
}: PulsePopoverViewProps) {
  const ctx = snapshot?.context ?? null;
  const quotas = snapshot?.quotas ?? [];
  const fraction = ctx ? clamp(ctx.fraction, 0, 1) : 0;
  const ctxPct = Math.round(fraction * 100);
  const ctxLevel = ctxPct >= 88 ? 'crit' : ctxPct >= 75 ? 'warn' : 'normal';
  const rows = ctx ? buildLegendRows(ctx.breakdown, ctx.usedTokens, ctx.maxTokens, lang) : [];
  const barSegments = rows.slice(0, 3);

  return (
    <Popover anchor={anchor} width={POPOVER_WIDTH} onClose={onClose}>
      <div class="sl-ctx-popover" data-level={ctxLevel}>
        <div class="sl-ctx-section">
          <div class="sl-ctx-head">
            <span class="sl-ctx-title">{t(lang, 'overview.context')}</span>
            {ctx ? (
              <span
                class="sl-ctx-head-right"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}
              >
                <span class="sl-ctx-summary">
                  {`${formatTokenCount(ctx.usedTokens, { lower: true })} / ${formatTokenCount(ctx.maxTokens, { lower: true })} (${ctxPct}%)`}
                </span>
                {ctx.usedTokens > 0 ? (
                  <button
                    type="button"
                    class="sl-ctx-cmp-pill"
                    title={t(lang, 'overview.compact')}
                    style={{ flexShrink: 0 }}
                    onClick={onCompact}
                  >
                    /compact
                  </button>
                ) : null}
              </span>
            ) : null}
          </div>
          {ctx?.model ? <div class="sl-ctx-sub">{ctx.model}</div> : null}
          {ctx ? (
            <>
              <div
                class="sl-ctx-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={ctxPct}
              >
                {barSegments.map((item) =>
                  item.pct > 0 ? (
                    <span
                      key={item.id}
                      class="sl-ctx-seg"
                      data-seg={item.id}
                      style={{ width: `${item.pct}%` }}
                    />
                  ) : null,
                )}
              </div>
              <div class="sl-ctx-legend">
                {rows.map((item) => (
                  <div key={item.id} class="sl-ctx-legend-row">
                    <span class="sl-ctx-legend-label">
                      <span class="sl-ctx-dot" data-seg={item.id} aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    <span class="sl-ctx-legend-vals">
                      <span>{formatTokenCount(item.tokens, { lower: true })}</span>
                      <span class="sl-ctx-pct">{`${item.pct.toFixed(1)}%`}</span>
                    </span>
                  </div>
                ))}
              </div>
              {compactNotice ? <MetaText>{compactNotice}</MetaText> : null}
            </>
          ) : (
            <MetaText>{t(lang, loading ? 'overview.readingContext' : 'overview.noActiveChat')}</MetaText>
          )}
        </div>

        <Divider />

        <div class="sl-ctx-quotas">
          <div class="sl-ctx-section-label">{t(lang, 'overview.quotas')}</div>
          {quotas.length > 0 ? (
            quotas.map((pool) => renderQuotaPool(pool, lang))
          ) : (
            <MetaText>{t(lang, 'overview.quotasUnavailable')}</MetaText>
          )}
        </div>
      </div>
    </Popover>
  );
}
