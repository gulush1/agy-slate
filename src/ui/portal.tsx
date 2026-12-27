import { Fragment, h, render } from 'preact';
import type { ComponentChildren } from 'preact';
import type { CornerStyle, DensityScale } from '../shared/config';
import { PORTAL_ID } from '../shared/protocol';
import { attachSlateShadowStyles } from './shadow-styles';

export type OverlayId =
  | 'settings'
  | 'memory'
  | 'pulse'
  | 'md-reader'
  | 'lightbox'
  | 'context-menu'
  | null;

export type ToastTone = 'neutral' | 'success' | 'warning' | 'danger';

export interface OverlayRenderProps {
  onClose: () => void;
  anchor: DOMRect | null;
  data?: unknown;
}

export interface PortalController {
  open(id: Exclude<OverlayId, null>, anchor?: DOMRect | null, data?: unknown): void;
  close(): void;
  toggle(id: Exclude<OverlayId, null>, anchor?: DOMRect | null, data?: unknown): void;
  getActive(): OverlayId;
  registerView(
    id: Exclude<OverlayId, null>,
    renderView: (props: OverlayRenderProps) => ComponentChildren,
  ): void;
  unregisterView(id: Exclude<OverlayId, null>): void;
  subscribeActive(listener: (active: OverlayId) => void): () => void;
  syncHostState(isLight: boolean, density: DensityScale, corners: CornerStyle): void;
  setEscapeGuard(fn: (() => boolean) | null): void;
  showToast(message: string, tone?: ToastTone): void;
  destroy(): void;
}

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

const TOAST_TTL_MS = 2600;
const MAX_TOASTS = 4;

export function createPortal(tokensCss: string, primitivesCss: string): PortalController {
  const existing = document.getElementById(PORTAL_ID);
  if (existing) existing.remove();

  const host = document.createElement('div');
  host.id = PORTAL_ID;
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });
  attachSlateShadowStyles(shadow, tokensCss, primitivesCss);

  const mount = document.createElement('div');
  mount.className = 'sl-portal-mount';
  shadow.appendChild(mount);

  const toastMount = document.createElement('div');
  toastMount.className = 'sl-toast-stack';
  shadow.appendChild(toastMount);

  const views = new Map<
    Exclude<OverlayId, null>,
    (props: OverlayRenderProps) => ComponentChildren
  >();
  const activeListeners = new Set<(next: OverlayId) => void>();
  const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();
  let toasts: ToastItem[] = [];
  let toastSeq = 0;
  let active: OverlayId = null;
  let anchor: DOMRect | null = null;
  let activeData: unknown = undefined;
  let escapeGuard: (() => boolean) | null = null;
  let keyListening = false;
  let outsideListening = false;
  let destroyed = false;

  const notifyActive = (): void => {
    for (const listener of Array.from(activeListeners)) {
      try {
        listener(active);
      } catch {
        void 0;
      }
    }
  };

  const renderToasts = (): void => {
    if (toasts.length === 0) {
      render(null, toastMount);
      return;
    }
    render(
      Fragment({
        children: toasts.map((item) =>
          h(
            'div',
            {
              key: item.id,
              class: 'sl-toast',
              'data-tone': item.tone,
              role: 'status',
              'aria-live': 'polite',
            },
            item.message,
          ),
        ),
      }),
      toastMount,
    );
  };

  const dismissToast = (id: number): void => {
    const timer = toastTimers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      toastTimers.delete(id);
    }
    const next = toasts.filter((item) => item.id !== id);
    if (next.length !== toasts.length) {
      toasts = next;
      if (!destroyed) renderToasts();
    }
  };

  const showToast = (message: string, tone: ToastTone = 'neutral'): void => {
    if (destroyed) return;
    const text = message.trim();
    if (!text) return;
    toastSeq += 1;
    const id = toastSeq;
    toasts = [...toasts, { id, message: text, tone }];
    while (toasts.length > MAX_TOASTS) {
      const oldest = toasts[0];
      if (!oldest) break;
      const tmr = toastTimers.get(oldest.id);
      if (tmr !== undefined) {
        clearTimeout(tmr);
        toastTimers.delete(oldest.id);
      }
      toasts = toasts.slice(1);
    }
    const timer = setTimeout(() => dismissToast(id), TOAST_TTL_MS);
    toastTimers.set(id, timer);
    renderToasts();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    if (escapeGuard) {
      try {
        if (escapeGuard()) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      } catch {
        void 0;
      }
    }
    event.preventDefault();
    event.stopPropagation();
    close();
  };

  const syncAppRegion = (noDrag: boolean): void => {
    if (noDrag) {
      host.style.setProperty('-webkit-app-region', 'no-drag');
      host.style.setProperty('app-region', 'no-drag');
      mount.style.setProperty('-webkit-app-region', 'no-drag');
      mount.style.setProperty('app-region', 'no-drag');
    } else {
      host.style.removeProperty('-webkit-app-region');
      host.style.removeProperty('app-region');
      mount.style.removeProperty('-webkit-app-region');
      mount.style.removeProperty('app-region');
    }
  };

  const onOutsideInteract = (event: Event): void => {
    const inside = event
      .composedPath()
      .some(
        (n) =>
          n instanceof Element &&
          n.matches('.sl-popover, .sl-ctx-menu, .sl-toast, .sv2-ctx-ring'),
      );
    if (!inside) close();
  };

  const syncOutsideListener = (enabled: boolean): void => {
    if (enabled === outsideListening) return;
    outsideListening = enabled;
    if (enabled) {
      window.addEventListener('pointerdown', onOutsideInteract, true);
      window.addEventListener('click', onOutsideInteract, true);
    } else {
      window.removeEventListener('pointerdown', onOutsideInteract, true);
      window.removeEventListener('click', onOutsideInteract, true);
    }
  };

  const syncKeyListener = (enabled: boolean): void => {
    if (enabled && !keyListening) {
      window.addEventListener('keydown', onKeyDown, true);
      keyListening = true;
    } else if (!enabled && keyListening) {
      window.removeEventListener('keydown', onKeyDown, true);
      keyListening = false;
    }
  };

  const renderActive = (): void => {
    if (active === null) {
      syncAppRegion(false);
      render(null, mount);
      return;
    }
    const view = views.get(active);
    if (!view) {
      syncAppRegion(false);
      render(null, mount);
      return;
    }
    syncAppRegion(true);
    render(Fragment({ children: view({ onClose: close, anchor, data: activeData }) }), mount);
  };

  const open = (
    id: Exclude<OverlayId, null>,
    nextAnchor: DOMRect | null = null,
    data?: unknown,
  ): void => {
    if (destroyed) return;
    const prev = active;
    active = id;
    anchor = nextAnchor;
    activeData = data;
    syncKeyListener(true);
    syncOutsideListener(id === 'pulse' || id === 'context-menu');
    renderActive();
    if (prev !== active) notifyActive();
  };

  const close = (): void => {
    if (active === null) return;
    active = null;
    anchor = null;
    activeData = undefined;
    syncAppRegion(false);
    syncKeyListener(false);
    syncOutsideListener(false);
    render(null, mount);
    notifyActive();
  };

  const toggle = (
    id: Exclude<OverlayId, null>,
    nextAnchor: DOMRect | null = null,
    data?: unknown,
  ): void => {
    if (destroyed) return;
    if (active === id) {
      close();
      return;
    }
    open(id, nextAnchor, data);
  };

  const getActive = (): OverlayId => active;

  const registerView = (
    id: Exclude<OverlayId, null>,
    renderView: (props: OverlayRenderProps) => ComponentChildren,
  ): void => {
    if (destroyed) return;
    views.set(id, renderView);
    if (active === id) renderActive();
  };

  const unregisterView = (id: Exclude<OverlayId, null>): void => {
    if (destroyed) return;
    views.delete(id);
    if (active === id) close();
  };

  const subscribeActive = (listener: (next: OverlayId) => void): (() => void) => {
    activeListeners.add(listener);
    return () => {
      activeListeners.delete(listener);
    };
  };

  const syncHostState = (isLight: boolean, density: DensityScale, corners: CornerStyle): void => {
    if (destroyed) return;
    host.setAttribute('data-slate-v2-theme', isLight ? 'light' : 'dark');
    host.setAttribute('data-slate-v2-density', density);
    host.setAttribute('data-slate-v2-corners', corners);
  };

  const setEscapeGuard = (fn: (() => boolean) | null): void => {
    escapeGuard = fn;
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    active = null;
    anchor = null;
    activeData = undefined;
    escapeGuard = null;
    syncAppRegion(false);
    syncKeyListener(false);
    syncOutsideListener(false);
    for (const timer of toastTimers.values()) {
      clearTimeout(timer);
    }
    toastTimers.clear();
    toasts = [];
    render(null, mount);
    render(null, toastMount);
    views.clear();
    activeListeners.clear();
    host.remove();
  };

  return {
    open,
    close,
    toggle,
    getActive,
    registerView,
    unregisterView,
    subscribeActive,
    syncHostState,
    setEscapeGuard,
    showToast,
    destroy,
  };
}
