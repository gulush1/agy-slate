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
            style={entry.primary ? { fontWeight: 600 } : undefined}
            onMouseEnter={() => setHighlightIdx(idx)}
            onClick={() => {
              onClose();
              entry.onSelect();
            }}
          >
            <span class="sl-ctx-item-main">{entry.label}</span>
            {entry.kbd ? <span class="sl-ctx-item-kbd">{entry.kbd}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
