import { createElement, render } from 'preact';
import { HOST_SEL, isHomeRoute } from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';
import tokensCss from '../../tokens/tokens.css';
import primitivesCss from '../../ui/primitives.css';
import { attachSlateShadowStyles } from '../../ui/shadow-styles';
import { HomeStudioView } from './HomeStudioView';

const MOUNT_CLASS = 'sv2-home-mount';
const HOME_TOUCH_SEL = `${HOST_SEL.homeRoot}, ${HOST_SEL.homeGreeting}`;
const JOB_SYNC = 'home-studio:sync';
const MUTATION_ID = 'home-studio:mutation';
const ROUTE_ID = 'home-studio:route';

function nodeTouchesHome(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  return (
    node.matches(HOME_TOUCH_SEL) ||
    node.closest(HOME_TOUCH_SEL) !== null ||
    node.querySelector(HOME_TOUCH_SEL) !== null
  );
}

function recordsTouchHome(records: readonly MutationRecord[]): boolean {
  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    if (!rec) continue;
    const target = rec.target instanceof Element ? rec.target : rec.target.parentElement;
    if (target) {
      if (target.closest(`.${MOUNT_CLASS}`)) continue;
      if (target.closest(HOME_TOUCH_SEL) !== null) return true;
    }
    if (rec.type === 'childList') {
      for (let j = 0; j < rec.addedNodes.length; j += 1) {
        const added = rec.addedNodes[j];
        if (added && nodeTouchesHome(added)) return true;
      }
      for (let j = 0; j < rec.removedNodes.length; j += 1) {
        const removed = rec.removedNodes[j];
        if (removed && nodeTouchesHome(removed)) return true;
      }
    }
  }
  return false;
}

function findHomeGreetingAnchor(): HTMLElement | null {
  const home = document.querySelector<HTMLElement>(HOST_SEL.homeRoot);
  if (!home || home.closest('[hidden], [inert], [aria-hidden="true"]')) return null;
  const greeting = home.querySelector<HTMLElement>(HOST_SEL.homeGreeting);
  if (!greeting || greeting.closest('[hidden], [inert], [aria-hidden="true"]')) return null;
  return greeting;
}

export function createHomeStudioModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let hostEl: HTMLDivElement | null = null;
  let mountEl: HTMLDivElement | null = null;
  let unsubRoute: (() => void) | null = null;
  let unsubMutation: (() => void) | null = null;
  let unsubTheme: (() => void) | null = null;

  const syncHostAttrs = (cfg: SlateConfig, isLight: boolean): void => {
    if (!hostEl) return;
    hostEl.setAttribute('data-slate-v2-theme', isLight ? 'light' : 'dark');
    hostEl.setAttribute('data-slate-v2-density', cfg.density);
    hostEl.setAttribute('data-slate-v2-corners', cfg.cornerStyle);
  };

  const unmountView = (): void => {
    if (mountEl) {
      render(null, mountEl);
      mountEl = null;
    }
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
    }
  };

  const renderView = (): void => {
    if (!ctx || !mountEl) return;
    render(
      createElement(HomeStudioView, { bridge: ctx.bridge, lang: ctx.getLanguage() }),
      mountEl,
    );
  };

  const ensureMounted = (greeting: HTMLElement): void => {
    if (!ctx) return;
    if (!hostEl || !mountEl) {
      hostEl = document.createElement('div');
      hostEl.className = MOUNT_CLASS;
      hostEl.setAttribute('data-ag-no-i18n', '');
      hostEl.setAttribute('translate', 'no');
      const shadow = hostEl.attachShadow({ mode: 'open' });
      attachSlateShadowStyles(shadow, tokensCss, primitivesCss);
      mountEl = document.createElement('div');
      shadow.appendChild(mountEl);
      syncHostAttrs(ctx.getConfig(), ctx.isLightTheme());
      renderView();
    }
    for (const stale of document.querySelectorAll(`.${MOUNT_CLASS}`)) {
      if (stale !== hostEl) stale.remove();
    }
    if (greeting.nextElementSibling !== hostEl) {
      greeting.insertAdjacentElement('afterend', hostEl);
    }
  };

  const scheduleSync = (): void => {
    if (!ctx) return;
    ctx.scheduler.schedule({
      id: JOB_SYNC,
      read: () => {
        if (!isHomeRoute()) return null;
        return findHomeGreetingAnchor();
      },
      write: (greeting) => {
        if (!ctx) return;
        if (!greeting) {
          unmountView();
          return;
        }
        ensureMounted(greeting);
      },
    });
  };

  const onMutation = (records: MutationRecord[]): void => {
    if (!ctx) return;
    if (hostEl && !hostEl.isConnected) {
      scheduleSync();
      return;
    }
    if (!recordsTouchHome(records)) {
      return;
    }
    if (!isHomeRoute()) {
      if (hostEl) scheduleSync();
      return;
    }
    if (!hostEl) {
      scheduleSync();
      return;
    }
    const greeting = findHomeGreetingAnchor();
    if (!greeting || greeting.nextElementSibling !== hostEl) {
      scheduleSync();
    }
  };

  return {
    id: 'home-studio',
    isEnabled(config: SlateConfig): boolean {
      return config.homeLayout === 'studio';
    },
    mount(runtimeCtx: RuntimeContext): void {
      ctx = runtimeCtx;
      unsubRoute = runtimeCtx.scheduler.onRouteChange(ROUTE_ID, () => {
        scheduleSync();
      });
      unsubMutation = runtimeCtx.scheduler.onMutation(MUTATION_ID, onMutation);
      unsubTheme = runtimeCtx.subscribeTheme((isLight) => {
        if (ctx) syncHostAttrs(ctx.getConfig(), isLight);
      });
      if (isHomeRoute()) {
        scheduleSync();
      }
    },
    update(config: SlateConfig): void {
      if (!ctx) return;
      syncHostAttrs(config, ctx.isLightTheme());
      renderView();
    },
    destroy(): void {
      unsubRoute?.();
      unsubRoute = null;
      unsubMutation?.();
      unsubMutation = null;
      unsubTheme?.();
      unsubTheme = null;
      ctx?.scheduler.cancel(JOB_SYNC);
      unmountView();
      ctx = null;
    },
  };
}
