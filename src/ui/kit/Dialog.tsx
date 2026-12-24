import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { clamp } from '../../shared/math';
import { IconButton } from './Controls';

export type DialogSize = 'sm' | 'md' | 'lg';

export interface DialogProps {
  title: string;
  subtitle?: string;
  size?: DialogSize;
  onClose: () => void;
  headerEnd?: ComponentChildren;
  footer?: ComponentChildren;
  children?: ComponentChildren;
}

export interface PopoverProps {
  anchor: DOMRect | null;
  width?: number;
  onClose: () => void;
  children?: ComponentChildren;
}

type PopoverPlacement = 'top' | 'bottom';

interface PopoverCoords {
  left: number;
  top: number;
  placement: PopoverPlacement;
}

const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 8;
const DEFAULT_POPOVER_WIDTH = 320;
const DEFAULT_POPOVER_HEIGHT = 200;

function computePopoverCoords(
  anchor: DOMRect | null,
  popWidth: number,
  popHeight: number,
): PopoverCoords {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - popWidth - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, vh - popHeight - VIEWPORT_MARGIN);

  if (anchor === null) {
    return {
      left: maxLeft,
      top: maxTop,
      placement: 'top',
    };
  }

  const preferredLeft = anchor.left + popWidth <= vw - VIEWPORT_MARGIN
    ? anchor.left
    : anchor.right - popWidth;
  const belowTop = anchor.bottom + ANCHOR_GAP;
  const aboveTop = anchor.top - ANCHOR_GAP - popHeight;
  const fitsBelow = belowTop + popHeight <= vh - VIEWPORT_MARGIN;
  const fitsAbove = aboveTop >= VIEWPORT_MARGIN;
  const spaceBelow = vh - VIEWPORT_MARGIN - belowTop;
  const spaceAbove = anchor.top - ANCHOR_GAP - VIEWPORT_MARGIN;
  const placeAbove = !fitsBelow && (fitsAbove || spaceAbove > spaceBelow);
  const preferredTop = placeAbove ? aboveTop : belowTop;

  return {
    left: clamp(preferredLeft, VIEWPORT_MARGIN, maxLeft),
    top: clamp(preferredTop, VIEWPORT_MARGIN, maxTop),
    placement: placeAbove ? 'top' : 'bottom',
  };
}

function CloseMark() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
    </svg>
  );
}

export function Dialog({
  title,
  subtitle,
  size = 'md',
  onClose,
  headerEnd,
  footer,
  children,
}: DialogProps) {
  useEffect(() => {
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      if (prevFocused && prevFocused.isConnected && typeof prevFocused.focus === 'function') {
        prevFocused.focus();
      }
    };
  }, []);

  return (
    <div
      class="sl-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div class="sl-dialog" data-size={size} role="dialog" aria-modal="true" aria-label={title}>
        <div class="sl-dialog-head">
          <div class="sl-row-main">
            <h2 class="sl-dialog-title">{title}</h2>
            {subtitle ? <div class="sl-dialog-sub">{subtitle}</div> : null}
          </div>
          <div class="sl-row-end">
            {headerEnd ?? null}
            <IconButton label="Close" onClick={onClose}>
              <CloseMark />
            </IconButton>
          </div>
        </div>
        <div class="sl-dialog-body sl-scroll">{children}</div>
        {footer ? <div class="sl-dialog-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Popover({ anchor, width, onClose, children }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<PopoverCoords>(() =>
    computePopoverCoords(anchor, width ?? DEFAULT_POPOVER_WIDTH, DEFAULT_POPOVER_HEIGHT),
  );

  useLayoutEffect(() => {
    const update = (): void => {
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const popWidth = width ?? (rect.width || el.offsetWidth || DEFAULT_POPOVER_WIDTH);
      const popHeight = rect.height || el.offsetHeight || DEFAULT_POPOVER_HEIGHT;
      const next = computePopoverCoords(anchor, popWidth, popHeight);
      setCoords((prev) =>
        prev.left === next.left && prev.top === next.top && prev.placement === next.placement
          ? prev
          : next,
      );
    };
    update();
    window.addEventListener('resize', update);
    const el = ref.current;
    const ro = typeof ResizeObserver === 'function' && el ? new ResizeObserver(update) : null;
    if (ro && el) ro.observe(el);
    return () => {
      window.removeEventListener('resize', update);
      ro?.disconnect();
    };
  }, [anchor, width]);

  const style = width !== undefined
    ? { left: `${coords.left}px`, top: `${coords.top}px`, width: `${width}px` }
    : { left: `${coords.left}px`, top: `${coords.top}px` };

  return (
    <div
      class="sl-backdrop"
      data-transparent="1"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div ref={ref} class="sl-popover" role="dialog" data-placement={coords.placement} style={style}>
        {children}
      </div>
    </div>
  );
}
