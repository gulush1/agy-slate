import type { ComponentChildren } from 'preact';
import { clamp } from '../../shared/math';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
export type StackGap = 'xs' | 'sm' | 'md';

export interface StackProps {
  gap?: StackGap;
  className?: string;
  children?: ComponentChildren;
}

export interface SplitProps {
  className?: string;
  children?: ComponentChildren;
}

export interface SectionProps {
  title: string;
  action?: ComponentChildren;
  children?: ComponentChildren;
}

export interface RowProps {
  label: string;
  description?: string;
  leading?: ComponentChildren;
  trailing?: ComponentChildren;
  active?: boolean;
  interactive?: boolean;
  onClick?: (event: MouseEvent) => void;
}

export interface CardProps {
  children?: ComponentChildren;
  className?: string;
}

export interface BadgeProps {
  tone?: Tone;
  children?: ComponentChildren;
}

export interface DotProps {
  tone?: Tone;
}

export interface ProgressBarProps {
  value: number;
  tone?: Tone;
}

export interface InlineActionsProps {
  children?: ComponentChildren;
}

export interface MetaTextProps {
  children?: ComponentChildren;
}

export interface ScrollAreaProps {
  children?: ComponentChildren;
  className?: string;
}

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ComponentChildren;
}

export function Stack({ gap = 'md', className, children }: StackProps) {
  return (
    <div
      class={className ? `sl-stack ${className}` : 'sl-stack'}
      data-gap={gap === 'md' ? undefined : gap}
    >
      {children}
    </div>
  );
}

export function Split({ className, children }: SplitProps) {
  return <div class={className ? `sl-split ${className}` : 'sl-split'}>{children}</div>;
}

export function Section({ title, action, children }: SectionProps) {
  return (
    <section class="sl-section">
      <div class="sl-section-title">
        <span>{title}</span>
        {action ?? null}
      </div>
      {children}
    </section>
  );
}

export function Row({
  label,
  description,
  leading,
  trailing,
  active = false,
  interactive = false,
  onClick,
}: RowProps) {
  const isInteractive = interactive || Boolean(onClick);
  return (
    <div
      class="sl-row"
      data-active={active ? '1' : undefined}
      data-interactive={isInteractive ? '1' : undefined}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? (event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.currentTarget.click();
        }
      } : undefined}
    >
      {leading ?? null}
      <div class="sl-row-main">
        <div class="sl-row-label">{label}</div>
        {description ? <div class="sl-row-desc">{description}</div> : null}
      </div>
      {trailing ? <div class="sl-row-end">{trailing}</div> : null}
    </div>
  );
}

export function Card({ children, className }: CardProps) {
  return <div class={className ? `sl-card ${className}` : 'sl-card'}>{children}</div>;
}

export function Badge({ tone = 'neutral', children }: BadgeProps) {
  return (
    <span class="sl-badge" data-tone={tone}>
      {children}
    </span>
  );
}

export function Dot({ tone = 'neutral' }: DotProps) {
  return <span class="sl-dot" data-tone={tone} aria-hidden="true" />;
}

export function Divider() {
  return <div class="sl-divider" role="separator" />;
}

export function ProgressBar({ value, tone = 'accent' }: ProgressBarProps) {
  const pct = Number.isFinite(value) ? clamp(value, 0, 100) : 0;
  return (
    <div
      class="sl-progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
    >
      <div class="sl-progress-fill" data-tone={tone} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function InlineActions({ children }: InlineActionsProps) {
  return <div class="sl-inline-actions">{children}</div>;
}

export function MetaText({ children }: MetaTextProps) {
  return <div class="sl-meta">{children}</div>;
}

export function ScrollArea({ children, className }: ScrollAreaProps) {
  return <div class={className ? `sl-scroll ${className}` : 'sl-scroll'}>{children}</div>;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div class="sl-empty">
      <div class="sl-row-label">{title}</div>
      {description ? <div class="sl-row-desc">{description}</div> : null}
      {action ?? null}
    </div>
  );
}
