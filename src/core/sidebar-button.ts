import type { OverlayId } from '../ui/portal';
import { HOST_SEL } from './host-dom';
import type { RuntimeContext } from './module';

const BTN_ATTR = 'data-slate-v2-btn';
const SVG_NS = 'http://www.w3.org/2000/svg';
const SIDEBAR_CONTAINER_SEL = `${HOST_SEL.sidebar}, ${HOST_SEL.sidebarNavItems}`;

export interface LineIconShape {
  tag: 'path' | 'circle' | 'rect' | 'line' | 'polygon' | 'ellipse';
  attrs: Record<string, string>;
}

export interface SidebarButtonSpec {
  id: 'memory' | 'settings';
  label: string;
  ariaLabel?: string;
  title: string;
  shortcutKey: string;
  overlayId: Exclude<OverlayId, null>;
  createIcon: () => SVGSVGElement;
  afterButtonId?: string;
  beforeButtonId?: string;
}

export interface SidebarButtonHandle {
  destroy(): void;
}

export function createLineIconSvg(shapes: readonly LineIconShape[]): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  for (const shape of shapes) {
    const el = document.createElementNS(SVG_NS, shape.tag);
    for (const [k, v] of Object.entries(shape.attrs)) {
      el.setAttribute(k, v);
    }
    svg.appendChild(el);
  }
  return svg;
}

function nodeTouchesSidebar(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  return node.matches(SIDEBAR_CONTAINER_SEL) || node.querySelector(SIDEBAR_CONTAINER_SEL) !== null;
}

function findDirectChild(parent: Element, target: Element | null): Element | null {
  if (!target) return null;
  let current: Element | null = target;
  while (current && current.parentElement && current.parentElement !== parent) {
    current = current.parentElement;
  }
  return current && current.parentElement === parent ? current : null;
}

function isShortcutMatch(event: KeyboardEvent, shortcutKey: string): boolean {
  const lower = shortcutKey.toLowerCase();
  const code = `Key${shortcutKey.toUpperCase()}`;
  return (
    event.altKey &&
    event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.repeat &&
    (event.code === code || event.key.toLowerCase() === lower)
  );
}

export function mountSidebarOverlayButton(
  ctx: RuntimeContext,
  spec: SidebarButtonSpec,
): SidebarButtonHandle {
  const jobId = `${spec.id}:sidebar-btn`;
  let button: HTMLButtonElement | null = null;
  let unsubMutation: (() => void) | null = null;
  let unsubActive: (() => void) | null = null;

  const syncActiveState = (active = ctx.portal.getActive()): void => {
    if (!button) return;
    if (active === spec.overlayId) {
      button.setAttribute('data-active', '1');
    } else {
      button.removeAttribute('data-active');
    }
  };

  const shouldSyncOnMutations = (records: MutationRecord[]): boolean => {
    if (!button || !button.isConnected) return true;
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      if (!rec) continue;
      const target = rec.target instanceof Element ? rec.target : rec.target.parentElement;
      if (target && (target.closest(HOST_SEL.conversationView) !== null || target.closest(HOST_SEL.baseUiPortal) !== null)) {
        continue;
      }
      if (target && (target.matches(HOST_SEL.sidebarNavItems) || target.closest(HOST_SEL.sidebarNavItems) !== null)) {
        return true;
      }
      if (rec.type === 'childList') {
        if (target && target.matches(HOST_SEL.sidebar)) return true;
        for (let j = 0; j < rec.addedNodes.length; j += 1) {
          const n = rec.addedNodes[j];
          if (n && nodeTouchesSidebar(n)) return true;
        }
        for (let j = 0; j < rec.removedNodes.length; j += 1) {
          const n = rec.removedNodes[j];
          if (n && nodeTouchesSidebar(n)) return true;
        }
      }
    }
    return false;
  };

  const onButtonClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    ctx.portal.toggle(spec.overlayId);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!isShortcutMatch(event, spec.shortcutKey)) return;
    event.preventDefault();
    event.stopPropagation();
    ctx.portal.toggle(spec.overlayId);
  };

  const ensureButton = (): HTMLButtonElement => {
    if (button) return button;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'sv2-sb-btn';
    el.setAttribute(BTN_ATTR, spec.id);
    el.setAttribute('aria-label', spec.ariaLabel ?? spec.label);
    el.setAttribute('title', spec.title);
    el.appendChild(spec.createIcon());
    const label = document.createElement('span');
    label.textContent = spec.label;
    el.appendChild(label);
    el.addEventListener('click', onButtonClick);
    button = el;
    return el;
  };

  const syncSidebarButton = (): void => {
    const nav = document.querySelector(HOST_SEL.sidebarNavItems);
    const sidebar = nav ? null : document.querySelector(HOST_SEL.sidebar);
    const container = nav ?? sidebar;
    if (!container) return;

    const btn = ensureButton();
    syncActiveState();
    const existing = document.querySelectorAll(`[${BTN_ATTR}="${spec.id}"]`);
    for (const node of existing) {
      if (node !== btn) node.remove();
    }

    if (nav) {
      const afterBtn = spec.afterButtonId
        ? nav.querySelector(`[${BTN_ATTR}="${spec.afterButtonId}"]`)
        : null;
      if (afterBtn && afterBtn.parentElement === nav) {
        if (btn.previousElementSibling !== afterBtn) {
          afterBtn.insertAdjacentElement('afterend', btn);
        }
        return;
      }
      const pluginsBtn = nav.querySelector(HOST_SEL.pluginsButton);
      const automationsBtn = pluginsBtn ? null : nav.querySelector(HOST_SEL.automationsButton);
      const anchor = findDirectChild(nav, pluginsBtn ?? automationsBtn);
      if (anchor) {
        if (btn.parentElement !== nav || btn.previousElementSibling !== anchor) {
          anchor.insertAdjacentElement('afterend', btn);
        }
        return;
      }
      const beforeBtn = spec.beforeButtonId
        ? nav.querySelector(`[${BTN_ATTR}="${spec.beforeButtonId}"]`)
        : null;
      if (beforeBtn && beforeBtn.parentElement === nav) {
        if (btn.nextElementSibling !== beforeBtn) {
          nav.insertBefore(btn, beforeBtn);
        }
        return;
      }
      if (btn.parentElement !== nav) {
        nav.appendChild(btn);
      }
      return;
    }

    const afterBtn = spec.afterButtonId
      ? container.querySelector(`[${BTN_ATTR}="${spec.afterButtonId}"]`)
      : null;
    if (afterBtn && afterBtn.parentElement === container) {
      if (btn.previousElementSibling !== afterBtn) {
        afterBtn.insertAdjacentElement('afterend', btn);
      }
      return;
    }
    if (btn.parentElement !== container) {
      container.insertBefore(btn, container.firstChild);
    }
  };

  const scheduleSync = (): void => {
    ctx.scheduler.schedule({
      id: jobId,
      write: syncSidebarButton,
    });
  };

  window.addEventListener('keydown', onKeyDown, true);
  unsubActive = ctx.portal.subscribeActive(syncActiveState);
  unsubMutation = ctx.scheduler.onMutation(jobId, (records) => {
    if (shouldSyncOnMutations(records)) scheduleSync();
  });
  scheduleSync();

  return {
    destroy(): void {
      unsubMutation?.();
      unsubMutation = null;
      unsubActive?.();
      unsubActive = null;
      ctx.scheduler.cancel(jobId);
      window.removeEventListener('keydown', onKeyDown, true);
      if (button) {
        button.removeEventListener('click', onButtonClick);
        button.remove();
        button = null;
      }
      for (const stale of document.querySelectorAll(`[${BTN_ATTR}="${spec.id}"]`)) {
        stale.remove();
      }
    },
  };
}
