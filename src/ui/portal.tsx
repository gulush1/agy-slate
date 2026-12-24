import { Fragment, render } from 'preact';
import type { ComponentChildren } from 'preact';
import type { DensityScale } from '../shared/config';
import { PORTAL_ID } from '../shared/protocol';

export type OverlayId = 'settings' | 'memory' | 'pulse' | null;

export interface OverlayRenderProps {
  onClose: () => void;
  anchor: DOMRect | null;
}

export interface PortalController {
  open(id: Exclude<OverlayId, null>, anchor?: DOMRect | null): void;
  close(): void;
  toggle(id: Exclude<OverlayId, null>, anchor?: DOMRect | null): void;
  getActive(): OverlayId;
  registerView(id: Exclude<OverlayId, null>, renderView: (props: OverlayRenderProps) => ComponentChildren): void;
  unregisterView(id: Exclude<OverlayId, null>): void;
  subscribeActive(listener: (active: OverlayId) => void): () => void;
  syncHostState(isLight: boolean, density: DensityScale): void;
  destroy(): void;
}

function attachStyles(shadow: ShadowRoot, tokensCss: string, primitivesCss: string): void {
  if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in shadow) {
    try {
      const tokensSheet = new CSSStyleSheet();
      tokensSheet.replaceSync(tokensCss);
      const primitivesSheet = new CSSStyleSheet();
      primitivesSheet.replaceSync(primitivesCss);
      shadow.adoptedStyleSheets = [tokensSheet, primitivesSheet];
      return;
    } catch {
      void 0;
    }
  }
  const tokensStyle = document.createElement('style');
  tokensStyle.textContent = tokensCss;
  const primitivesStyle = document.createElement('style');
  primitivesStyle.textContent = primitivesCss;
  shadow.appendChild(tokensStyle);
  shadow.appendChild(primitivesStyle);
}

export function createPortal(tokensCss: string, primitivesCss: string): PortalController {
  const existing = document.getElementById(PORTAL_ID);
  if (existing) existing.remove();

  const host = document.createElement('div');
  host.id = PORTAL_ID;
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });
  attachStyles(shadow, tokensCss, primitivesCss);

  const mount = document.createElement('div');
  mount.className = 'sl-portal-mount';
  shadow.appendChild(mount);

  const views = new Map<Exclude<OverlayId, null>, (props: OverlayRenderProps) => ComponentChildren>();
  const activeListeners = new Set<(next: OverlayId) => void>();
  let active: OverlayId = null;
  let anchor: DOMRect | null = null;
  let keyListening = false;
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

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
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
      render(null, mount);
      return;
    }
    const view = views.get(active);
    if (!view) {
      render(null, mount);
      return;
    }
    render(Fragment({ children: view({ onClose: close, anchor }) }), mount);
  };

  const open = (id: Exclude<OverlayId, null>, nextAnchor: DOMRect | null = null): void => {
    if (destroyed) return;
    const prev = active;
    active = id;
    anchor = nextAnchor;
    syncKeyListener(true);
    renderActive();
    if (prev !== active) notifyActive();
  };

  const close = (): void => {
    if (active === null) return;
    active = null;
    anchor = null;
    syncKeyListener(false);
    render(null, mount);
    notifyActive();
  };

  const toggle = (id: Exclude<OverlayId, null>, nextAnchor: DOMRect | null = null): void => {
    if (destroyed) return;
    if (active === id) {
      close();
      return;
    }
    open(id, nextAnchor);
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

  const syncHostState = (isLight: boolean, density: DensityScale): void => {
    if (destroyed) return;
    host.setAttribute('data-slate-v2-theme', isLight ? 'light' : 'dark');
    host.setAttribute('data-slate-v2-density', density);
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    active = null;
    anchor = null;
    syncKeyListener(false);
    render(null, mount);
    views.clear();
    activeListeners.clear();
    host.remove();
  };

  return { open, close, toggle, getActive, registerView, unregisterView, subscribeActive, syncHostState, destroy };
}
