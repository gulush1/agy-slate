import { useState } from 'preact/hooks';
import { formatTokenCount } from '../../core/host-dom';
import { t, type ResolvedLang } from '../../shared/i18n';
import { clamp } from '../../shared/math';
import type {
  PulseBreakdownItem,
  PulseQuotaPool,
  PulseQuotaWindow,
  PulseSnapshot,
} from '../../shared/protocol';
import { MetaText, Popover } from '../../ui/kit';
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

const POPOVER_WIDTH = 304;
const COMPACT_WARN_PCT = 75;
const COMPACT_CRIT_PCT = 88;
const QUOTA_WARN_THRESHOLD = 0.25;
const QUOTA_DANGER_THRESHOLD = 0.1;

type SegKind = 'messages' | 'tools' | 'system' | 'free';
type QuotaBarState = 'normal' | 'warn' | 'crit';

interface LegendRow {
  id: SegKind;
  label: string;
  tokens: number;
  pct: number;
}

function quotaBarState(remaining: number | null): QuotaBarState {
  if (remaining === null) return 'normal';
  if (remaining <= QUOTA_DANGER_THRESHOLD) return 'crit';
  if (remaining <= QUOTA_WARN_THRESHOLD) return 'warn';
  return 'normal';
}

function effectiveRemaining(win: PulseQuotaWindow | null): number | null {
  if (!win || !win.available || win.disabled) return null;
  if (win.expired) return 1;
  if (win.remaining === null || !Number.isFinite(win.remaining)) return null;
  return clamp(win.remaining, 0, 1);
}

function formatCompactEta(iso: string | null): string {
  if (!iso) return '';
  const targetMs = Date.parse(iso);
  if (!Number.isFinite(targetMs)) return '';
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) return '';
  const totalMin = Math.max(1, Math.ceil(diffMs / 60000));
  if (totalMin < 60) return `${totalMin}m`;
  const totalHrs = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHrs < 24) return `${totalHrs}h${remMin}m`;
  const days = Math.floor(totalHrs / 24);
  const remHrs = totalHrs % 24;
  return `${days}d${remHrs}h`;
}

function formatWindowVal(win: PulseQuotaWindow | null, rem: number | null): string {
  if (rem === null) return '—';
  const pct = `${Math.round(rem * 100)}%`;
  const eta = win && !win.expired ? formatCompactEta(win.resetAt) : '';
  return eta ? `${pct} · ${eta}` : pct;
}

function formatWindowTitle(lang: ResolvedLang, win: PulseQuotaWindow | null): string | undefined {
  if (!win || win.expired) return undefined;
  const reset = formatResetRelative(win.resetAt);
  return reset ? t(lang, 'overview.resetIn', { time: reset }) : undefined;
}

function formatSpeedMeta(
  tps: number | null | undefined,
  ttftSeconds: number | null | undefined,
): string | null {
  const hasTps = typeof tps === 'number' && Number.isFinite(tps) && tps > 0;
  const hasTtft = typeof ttftSeconds === 'number' && Number.isFinite(ttftSeconds) && ttftSeconds > 0;
  if (hasTps && hasTtft) {
    return `${tps.toFixed(1)} tok/s · ${ttftSeconds.toFixed(1)}s`;
  }
  if (hasTps) {
    return `${tps.toFixed(1)} tok/s`;
  }
  if (hasTtft) {
    return `${ttftSeconds.toFixed(1)}s`;
  }
  return null;
}

function formatCacheMeta(cacheHitRate: number | null | undefined): string | null {
  if (cacheHitRate === null || cacheHitRate === undefined || !Number.isFinite(cacheHitRate)) {
    return null;
  }
  return `${(clamp(cacheHitRate, 0, 1) * 100).toFixed(1)}%`;
}

function pickActiveQuotaPool(
  pools: ReadonlyArray<PulseQuotaPool>,
  model: string | null,
  selectedId: string | null,
): PulseQuotaPool | null {
  if (pools.length === 0) return null;
  if (selectedId) {
    const manual = pools.find((p) => p.id === selectedId);
    if (manual) return manual;
  }
  const name = model ?? '';
  if (/argon|wtu/i.test(name)) {
    const hit = pools.find((p) => p.kind === 'argon');
    if (hit) return hit;
  }
  if (/orchestrat/i.test(name)) {
    const hit = pools.find((p) => p.kind === 'orchestrator');
    if (hit) return hit;
  }
  if (/claude|sonnet|opus|haiku|anthropic|gpt|openai/i.test(name)) {
    const hit = pools.find((p) => p.kind === 'claude');
    if (hit) return hit;
  }
  const gemini = pools.find((p) => p.kind === 'gemini');
  return gemini ?? pools[0] ?? null;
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

function renderQuotaWindowRow(
  key: string,
  label: string,
  win: PulseQuotaWindow | null,
  rem: number | null,
  lang: ResolvedLang,
) {
  if (rem === null) return null;
  const pct = clamp(rem * 100, 0, 100);
  const state = quotaBarState(rem);
  return (
    <div key={key} class="sl-ctx-q-row">
      <span class="sl-ctx-q-name">{label}</span>
      <span class="sl-ctx-q-val" title={formatWindowTitle(lang, win)}>
        {formatWindowVal(win, rem)}
      </span>
      <div
        class="sl-ctx-q-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <span
          class="sl-ctx-q-fill"
          data-state={state}
          style={{ width: `${pct.toFixed(1)}%` }}
        />
      </div>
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
  const [selectedPoolId, setSelectedPoolId] = useState<string | null>(null);
  const ctx = snapshot?.context ?? null;
  const rawQuotas = snapshot?.quotas ?? [];
  const activePools = rawQuotas.filter(
    (p) => effectiveRemaining(p.fiveHour) !== null || effectiveRemaining(p.weekly) !== null,
  );
  const pools = activePools.length > 0 ? activePools : rawQuotas;
  const chosenPool = pickActiveQuotaPool(pools, ctx?.model ?? null, selectedPoolId);

  const fraction = ctx ? clamp(ctx.fraction, 0, 1) : 0;
  const ctxPct = Math.round(fraction * 100);
  const ctxLevel = ctxPct >= COMPACT_CRIT_PCT ? 'crit' : ctxPct >= COMPACT_WARN_PCT ? 'warn' : 'normal';
  const rows = ctx ? buildLegendRows(ctx.breakdown, ctx.usedTokens, ctx.maxTokens, lang) : [];
  const activeSegments = rows.slice(0, 3).filter((item) => item.pct > 0);
  const speedMeta = ctx ? formatSpeedMeta(ctx.tps, ctx.ttftSeconds) : null;
  const cacheMeta = ctx ? formatCacheMeta(ctx.cacheHitRate) : null;
  const modelMeta = ctx
    ? `${ctx.model || '—'}${ctx.subagentCount && ctx.subagentCount > 0 ? ` · ${ctx.subagentCount} sub` : ''}`
    : '—';

  const fiveRem = chosenPool ? effectiveRemaining(chosenPool.fiveHour) : null;
  const weekRem = chosenPool ? effectiveRemaining(chosenPool.weekly) : null;

  return (
    <Popover anchor={anchor} width={POPOVER_WIDTH} onClose={onClose}>
      <div class="sl-ctx-popover" data-level={ctxLevel}>
        <div class="sl-ctx-section">
          <div class="sl-ctx-head">
            <span class="sl-ctx-title">{t(lang, 'overview.context')}</span>
            {ctx ? (
              <span class="sl-ctx-head-right">
                <span class="sl-ctx-summary">
                  {`${formatTokenCount(ctx.usedTokens, { lower: true })} / ${formatTokenCount(ctx.maxTokens, { lower: true })} (${ctxPct}%)`}
                </span>
                {ctxPct >= COMPACT_WARN_PCT && ctx.usedTokens > 0 ? (
                  <button
                    type="button"
                    class="sl-ctx-cmp-pill"
                    title={t(lang, 'overview.compact')}
                    onClick={onCompact}
                  >
                    /compact
                  </button>
                ) : null}
              </span>
            ) : null}
          </div>
          {ctx ? (
            <>
              <div
                class="sl-ctx-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={ctxPct}
              >
                {activeSegments.map((item, idx) => {
                  const isFirst = idx === 0;
                  const isLast = idx === activeSegments.length - 1;
                  const cls = `sl-ctx-seg${isFirst ? ' is-first' : ''}${isLast ? ' is-last' : ''}`;
                  return (
                    <span
                      key={item.id}
                      class={cls}
                      data-seg={item.id}
                      style={{ width: `${item.pct}%` }}
                    />
                  );
                })}
              </div>
              <div class="sl-ctx-rows">
                {rows.map((item) => (
                  <div key={item.id} class="sl-ctx-row">
                    <span class="sl-ctx-row-label">
                      <span class="sl-ctx-dot" data-seg={item.id} aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    <span class="sl-ctx-tokens">{formatTokenCount(item.tokens, { lower: true })}</span>
                    <span class="sl-ctx-pct">{`${item.pct.toFixed(1)}%`}</span>
                  </div>
                ))}
              </div>
              <div class="sl-ctx-meta">
                <div class="sl-ctx-mrow">
                  <span class="sl-ctx-mlbl">{t(lang, 'overview.model')}</span>
                  <span class="sl-ctx-mval">{modelMeta}</span>
                </div>
                {speedMeta ? (
                  <div class="sl-ctx-mrow">
                    <span class="sl-ctx-mlbl">{t(lang, 'overview.speed')}</span>
                    <span class="sl-ctx-mval">{speedMeta}</span>
                  </div>
                ) : null}
                {cacheMeta !== null ? (
                  <div class="sl-ctx-mrow">
                    <span class="sl-ctx-mlbl">{t(lang, 'overview.cache')}</span>
                    <span class="sl-ctx-mval">{cacheMeta}</span>
                  </div>
                ) : null}
              </div>
              {compactNotice ? <MetaText>{compactNotice}</MetaText> : null}
            </>
          ) : (
            <MetaText>{t(lang, loading ? 'overview.readingContext' : 'overview.noActiveChat')}</MetaText>
          )}
        </div>

        <div class="sl-ctx-quotas">
          <div class="sl-ctx-q-head">
            <span class="sl-ctx-q-title">{t(lang, 'overview.planUsage')}</span>
            {pools.length > 1 ? (
              <div class="sl-ctx-q-tabs">
                {pools.map((pool) => {
                  const isActive = chosenPool?.id === pool.id;
                  return (
                    <button
                      key={pool.id}
                      type="button"
                      class="sl-ctx-q-tab"
                      aria-pressed={isActive}
                      data-active={isActive ? '1' : undefined}
                      onClick={() => setSelectedPoolId(pool.id)}
                    >
                      {pool.name}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
          {chosenPool && (fiveRem !== null || weekRem !== null) ? (
            <div class="sl-ctx-q-rows">
              {renderQuotaWindowRow(
                `${chosenPool.id}-5h`,
                t(lang, 'overview.fiveHourLimit'),
                chosenPool.fiveHour,
                fiveRem,
                lang,
              )}
              {renderQuotaWindowRow(
                `${chosenPool.id}-week`,
                t(lang, 'overview.weeklyAllModels'),
                chosenPool.weekly,
                weekRem,
                lang,
              )}
            </div>
          ) : (
            <MetaText>{t(lang, 'overview.quotasUnavailable')}</MetaText>
          )}
        </div>
      </div>
    </Popover>
  );
}
