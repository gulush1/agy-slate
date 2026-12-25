import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { clamp } from '../../shared/math';

export interface ContextMenuItem {
  id: string;
  label: string;
  kbd?: string;
  primary?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

export type ContextMenuEntry = ContextMenuItem | { type: 'sep'; id: string };

export interface ContextMenuViewProps {
  x: number;
  y: number;
  selection: string;
  ariaLabel?: string;
  items: readonly ContextMenuEntry[];
  onClose: () => void;
}

const VIEWPORT_MARGIN = 8;
const MAX_QUOTE_CHARS = 46;

function renderItemIcon(id: string) {
  const base = {
    width: 15,
    height: 15,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.8,
    'stroke-linecap': 'round' as const,
    'stroke-linejoin': 'round' as const,
    class: 'sl-ctx-item-ico',
    'aria-hidden': true,
  };
  if (id === 'copy') {
    return (
      <svg {...base}>
        <rect x="9" y="9" width="13" height="13" rx="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
      </svg>
    );
  }
  if (id === 'btw') {
    return (
      <svg {...base}>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M15 3v18" />
      </svg>
    );
  }
  if (id === 'plan') {
    return (
      <svg {...base}>
        <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
      </svg>
    );
  }
  if (id === 'compact') {
    return (
      <svg {...base}>
        <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" />
      </svg>
    );
  }
  if (id === 'learn') {
    return (
      <svg {...base}>
        <path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
      </svg>
    );
  }
  if (id === 'grill-me') {
    return (
      <svg {...base}>
        <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
      </svg>
    );
  }
  return (
    <svg {...base}>
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function isSeparator(entry: ContextMenuEntry): entry is { type: 'sep'; id: string } {
  return 'type' in entry && entry.type === 'sep';
}

function truncateQuote(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= MAX_QUOTE_CHARS) return collapsed;
  return `${collapsed.slice(0, MAX_QUOTE_CHARS - 1).trimEnd()}…`;
}

export function ContextMenuView({
  x,
  y,
  selection,
  ariaLabel,
  items,
  onClose,
}: ContextMenuViewProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const actions = items.filter((entry): entry is ContextMenuItem => !isSeparator(entry));
  const [highlightIdx, setHighlightIdx] = useState<number>(0);

  useEffect(() => {
    setHighlightIdx(0);
  }, [x, y, selection, items.length]);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);
    el.style.left = `${Math.round(clamp(x, VIEWPORT_MARGIN, maxLeft))}px`;
    el.style.top = `${Math.round(clamp(y, VIEWPORT_MARGIN, maxTop))}px`;
    el.focus({ preventScroll: true });
  }, [x, y, selection, items.length]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      const el = menuRef.current;
      if (!el) return;
      if (!event.composedPath().includes(el)) {
        onClose();
      }
    };
    const onBlur = (): void => onClose();
    const onResize = (): void => onClose();
    const onScroll = (event: Event): void => {
      const el = menuRef.current;
      if (el && event.composedPath().includes(el)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent): void => {
    const count = actions.length;
    if (count === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      setHighlightIdx((prev) => (prev + 1) % count);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      setHighlightIdx((prev) => (prev - 1 + count) % count);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      event.stopPropagation();
      setHighlightIdx(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      setHighlightIdx(count - 1);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const current = actions[highlightIdx];
      if (!current) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      current.onSelect();
    }
  };

  const normalizedQuote = selection.replace(/\s+/g, ' ').trim();
  const truncatedQuote = normalizedQuote ? truncateQuote(normalizedQuote) : '';
  let actionCursor = -1;

  return (
    <div
      ref={menuRef}
      class="sl-ctx-menu"
      role="menu"
      aria-label={ariaLabel}
      tabIndex={-1}
      style={{ left: `${Math.round(x)}px`, top: `${Math.round(y)}px` }}
      onKeyDown={onKeyDown}
    >
      {truncatedQuote ? (
        <div class="sl-ctx-quote" title={normalizedQuote}>
          {truncatedQuote}
        </div>
      ) : null}
      {items.map((entry) => {
        if (isSeparator(entry)) {
          return <hr key={entry.id} class="sl-ctx-sep" role="separator" />;
        }
        actionCursor += 1;
        const idx = actionCursor;
        const highlighted = idx === highlightIdx;
        return (
          <button
            key={entry.id}
            type="button"
            class="sl-ctx-item"
            role="menuitem"
            data-highlighted={highlighted ? '1' : '0'}
            data-danger={entry.danger ? '1' : undefined}
            onMouseEnter={() => setHighlightIdx(idx)}
            onClick={() => {
              onClose();
              entry.onSelect();
            }}
          >
            {renderItemIcon(entry.id)}
            <span class="sl-ctx-item-main">{entry.label}</span>
            {entry.kbd ? <span class="sl-ctx-item-kbd">{entry.kbd}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
