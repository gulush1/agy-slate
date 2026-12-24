import { clamp } from '../../shared/math';
import type { PulseBreakdownItem, PulseQuotaPool, PulseQuotaWindow, PulseSnapshot } from '../../shared/protocol';
import {
  Badge,
  Button,
  Card,
  Divider,
  Dot,
  EmptyState,
  Popover,
  ProgressBar,
  Row,
  Section,
  Stack,
} from '../../ui/kit';
import type { Tone } from '../../ui/kit';
import { formatResetRelative, formatTokens } from './collector';

export interface PulsePopoverViewProps {
  snapshot: PulseSnapshot | null;
  loading: boolean;
  compactNotice?: string | null;
  onCompact: () => void;
  onClose: () => void;
  anchor: DOMRect | null;
}

const COMPACT_SHOW_THRESHOLD = 0.8;
const CTX_WARN_THRESHOLD = 0.8;
const CTX_DANGER_THRESHOLD = 0.85;
const QUOTA_WARN_THRESHOLD = 0.25;
const QUOTA_DANGER_THRESHOLD = 0.1;

function contextTone(fraction: number): Tone {
  if (fraction >= CTX_DANGER_THRESHOLD) return 'danger';
  if (fraction >= CTX_WARN_THRESHOLD) return 'warning';
  return 'accent';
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

function formatWindowPart(prefix: string, win: PulseQuotaWindow | null): string | null {
  const rem = effectiveRemaining(win);
  if (rem === null && (!win || !win.available || win.disabled)) return null;
  const pct = formatPct(rem);
  const reset = win && !win.expired ? formatResetRelative(win.resetAt) : '';
  return reset ? `${prefix} ${pct} · ${reset}` : `${prefix} ${pct}`;
}

function breakdownTone(item: PulseBreakdownItem): Tone {
  if (item.id === 'system') return 'neutral';
  if (item.id === 'tools') return 'accent';
  return 'neutral';
}

function renderQuotaPool(pool: PulseQuotaPool) {
  const fiveRem = effectiveRemaining(pool.fiveHour);
  const weekRem = effectiveRemaining(pool.weekly);
  const primaryBarRem = weekRem ?? fiveRem;
  const worstRem =
    fiveRem !== null && weekRem !== null ? Math.min(fiveRem, weekRem) : fiveRem ?? weekRem;
  const parts = [
    formatWindowPart('5h', pool.fiveHour),
    formatWindowPart('Wk', pool.weekly),
  ].filter((part): part is string => part !== null);
  const description = parts.length > 0 ? parts.join('   ') : 'No active window';
  const trailingText = weekRem !== null ? `Wk ${formatPct(weekRem)}` : fiveRem !== null ? `5h ${formatPct(fiveRem)}` : '—';
  const trailingTone = quotaTone(weekRem ?? fiveRem);

  return (
    <Card key={pool.id}>
      <Stack gap="xs">
        <Row
          leading={<Dot tone={quotaTone(worstRem)} />}
          label={pool.name}
          description={description}
          trailing={<Badge tone={trailingTone}>{trailingText}</Badge>}
        />
        {primaryBarRem !== null ? (
          <ProgressBar value={primaryBarRem * 100} tone={quotaTone(primaryBarRem)} />
        ) : null}
      </Stack>
    </Card>
  );
}

export function PulsePopoverView({
  snapshot,
  loading,
  compactNotice,
  onCompact,
  onClose,
  anchor,
}: PulsePopoverViewProps) {
  const ctx = snapshot?.context ?? null;
  const quotas = snapshot?.quotas ?? [];
  const fraction = ctx ? clamp(ctx.fraction, 0, 1) : 0;
  const ctxPct = Math.round(fraction * 100);
  const showCompact = ctx !== null && fraction >= COMPACT_SHOW_THRESHOLD;
  const ctxSummary = ctx
    ? `${formatTokens(ctx.usedTokens)} / ${formatTokens(ctx.maxTokens)} · ${ctxPct}%`
    : '';
  const ctxTone = contextTone(fraction);

  return (
    <Popover anchor={anchor} width={360} onClose={onClose}>
      <Section
        title="Context Window"
        action={
          showCompact ? (
            <Button variant="primary" size="sm" onClick={onCompact}>
              /compact
            </Button>
          ) : undefined
        }
      >
        {ctx ? (
          <Card>
            <Stack gap="xs">
              <Row
                leading={<Dot tone={ctxTone} />}
                label={ctx.model ?? 'Active model'}
                description={ctxSummary}
                trailing={<Badge tone={ctxTone}>{ctxPct}%</Badge>}
              />
              <ProgressBar value={fraction * 100} tone={ctxTone} />
              {ctx.breakdown.length > 0 ? (
                <Row
                  label="Breakdown"
                  trailing={
                    <>
                      {ctx.breakdown.map((item) => (
                        <Badge key={item.id} tone={breakdownTone(item)}>
                          {`${item.label} ${formatTokens(item.tokens)}`}
                        </Badge>
                      ))}
                    </>
                  }
                />
              ) : null}
              {compactNotice ? <Badge tone="warning">{compactNotice}</Badge> : null}
            </Stack>
          </Card>
        ) : (
          <EmptyState
            title={loading ? 'Reading context...' : 'No active conversation'}
            description="Open a conversation to inspect live context window usage."
          />
        )}
      </Section>

      <Divider />

      <Section title="Model Quotas">
        {quotas.length > 0 ? (
          quotas.map(renderQuotaPool)
        ) : (
          <EmptyState
            title={loading ? 'Loading quotas...' : 'Quotas unavailable'}
            description="Account quota windows will appear once Antigravity reports them."
          />
        )}
      </Section>
    </Popover>
  );
}
