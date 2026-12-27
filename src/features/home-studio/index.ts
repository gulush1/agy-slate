import { createElement, render } from 'preact';
import { HOST_SEL, isHomeRoute } from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';
import tokensCss from '../../tokens/tokens.css';
import primitivesCss from '../../ui/primitives.css';
import { attachSlateShadowStyles } from '../../ui/shadow-styles';
import { DITHER_CLASS, mountHomeDither, type HomeDitherHandle } from './home-dither';
import { HomeStudioView } from './HomeStudioView';

const MOUNT_CLASS = 'sv2-home-mount';
const IGNORED_SEL = `.${MOUNT_CLASS},.${DITHER_CLASS}`;
const HOME_TOUCH_SEL = `${HOST_SEL.homeRoot},${HOST_SEL.homeGreeting}`;
const HIDDEN_SEL = '[hidden],[inert],[aria-hidden="true"]';
const JOB_SYNC = 'home-studio:sync';

const isIgnored = (node: Node): boolean =>
  node instanceof Element && Boolean(node.closest(IGNORED_SEL));

const nodeTouchesHome = (node: Node): boolean =>
  node instanceof Element &&
  !isIgnored(node) &&
  Boolean(node.closest(HOME_TOUCH_SEL) || node.querySelector(HOME_TOUCH_SEL));

function recordsTouchHome(records: readonly MutationRecord[]): boolean {
  for (const rec of records) {
    const t = rec.target instanceof Element ? rec.target : rec.target.parentElement;
    if (t?.closest(IGNORED_SEL)) continue;
    if (rec.type === 'childList') {
      const nodes = [...rec.addedNodes, ...rec.removedNodes].filter((n) => !isIgnored(n));
      if (!nodes.length) continue;
      if (nodes.some(nodeTouchesHome)) return true;
    }
    if (t?.closest(HOME_TOUCH_SEL)) return true;
  }
  return false;
}

function findHomeGreetingAnchor(): HTMLElement | null {
  const g = document.querySelector<HTMLElement>(`${HOST_SEL.homeRoot} ${HOST_SEL.homeGreeting}`);
  return g && !g.closest(HIDDEN_SEL) ? g : null;
}

export function createHomeStudioModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let hostEl: HTMLDivElement | null = null;
  let mountEl: HTMLDivElement | null = null;
  let dither: HomeDitherHandle | null = null;
  let unsubs: Array<() => void> = [];

  const isDitherActive = (): boolean =>
    Boolean(ctx && ctx.isWindowActive() && !ctx.portal.getActive());

  const syncView = (): void => {
    if (!ctx || !hostEl || !mountEl) return;
    const cfg = ctx.getConfig();
    const set = (k: string, v: string): void => hostEl?.setAttribute(`data-slate-v2-${k}`, v);
    set('theme', ctx.isLightTheme() ? 'light' : 'dark');
    set('density', cfg.density);
    set('corners', cfg.cornerStyle);
    render(createElement(HomeStudioView, { bridge: ctx.bridge, lang: ctx.getLanguage() }), mountEl);
  };

  const unmountView = (): void => {
    dither?.destroy();
    dither = null;
    if (mountEl) {
      render(null, mountEl);
      mountEl = null;
    }
    hostEl?.remove();
    hostEl = null;
  };

  const ensureMounted = (greeting: HTMLElement): void => {
    if (!ctx) return;
    const doc = document;
    const home = greeting.closest<HTMLElement>(HOST_SEL.homeRoot);
    if (home) {
      if (dither?.canvas && dither.canvas.parentElement !== home) {
        dither.destroy();
        dither = null;
      }
      if (!dither) dither = mountHomeDither(home, isDitherActive(), ctx.isLightTheme());
      else {
        if (dither.canvas && home.firstElementChild !== dither.canvas) home.prepend(dither.canvas);
        dither.setActive(isDitherActive());
      }
    }
    if (!hostEl || !mountEl) {
      hostEl = doc.createElement('div');
      hostEl.className = MOUNT_CLASS;
      hostEl.setAttribute('data-ag-no-i18n', '');
      hostEl.translate = false;
      const shadow = hostEl.attachShadow({ mode: 'open' });
      attachSlateShadowStyles(shadow, tokensCss, primitivesCss);
      mountEl = shadow.appendChild(doc.createElement('div'));
      syncView();
    }
    for (const el of doc.querySelectorAll(`.${MOUNT_CLASS}`)) {
      if (el !== hostEl) el.remove();
    }
    if (greeting.nextElementSibling !== hostEl) {
      greeting.insertAdjacentElement('afterend', hostEl);
    }
  };

  const scheduleSync = (): void => {
    ctx?.scheduler.schedule({
      id: JOB_SYNC,
      read: () => (isHomeRoute() ? findHomeGreetingAnchor() : null),
      write: (greeting) => {
        if (ctx) {
          if (greeting) ensureMounted(greeting);
          else unmountView();
        }
      },
    });
  };

  const onMutation = (records: MutationRecord[]): void => {
    if (
      ctx &&
      ((hostEl && !hostEl.isConnected) ||
        (dither?.canvas && !dither.canvas.isConnected) ||
        recordsTouchHome(records))
    ) {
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
      const syncActive = (): void => dither?.setActive(isDitherActive());
      unsubs = [
        runtimeCtx.scheduler.onRouteChange('home-studio:route', scheduleSync),
        runtimeCtx.scheduler.onMutation('home-studio:mutation', onMutation),
        runtimeCtx.subscribeTheme((isLight) => {
          hostEl?.setAttribute('data-slate-v2-theme', isLight ? 'light' : 'dark');
          dither?.syncTheme(isLight);
        }),
        runtimeCtx.subscribeWindowActive(syncActive),
        runtimeCtx.portal.subscribeActive(syncActive),
      ];
      if (isHomeRoute()) scheduleSync();
    },
    update(): void {
      syncView();
    },
    destroy(): void {
      unsubs.splice(0).forEach((fn) => fn());
      ctx?.scheduler.cancel(JOB_SYNC);
      unmountView();
      ctx = null;
    },
  };
}
