import { createContextMenuModule } from '../features/context-menu';
import { createExecVizModule } from '../features/exec-viz';
import { createHomeStudioModule } from '../features/home-studio';
import { createIconsModule } from '../features/icons';
import { createMascotsModule } from '../features/mascots';
import { createMdReaderModule } from '../features/md-reader';
import { createMemoryModule } from '../features/memory';
import { createPerfGuardModule } from '../features/perf-guard';
import { createPulseModule } from '../features/pulse';
import { createSettingsModule } from '../features/settings';
import { createSidebarOverviewModule } from '../features/sidebar-overview';
import { createWorkbenchModule } from '../features/workbench';
import { mergeConfig, sanitizeConfig, type SlateConfig } from '../shared/config';
import { resolveLanguage } from '../shared/i18n';
import { RUNTIME_GLOBAL } from '../shared/protocol';
import hostChromeCss from '../styles/host-chrome.css';
import hostFeaturesCss from '../styles/host-features.css';
import hostOverlaysCss from '../styles/host-overlays.css';
import tokensCss from '../tokens/tokens.css';
import { createPortal, type OverlayId } from '../ui/portal';
import primitivesCss from '../ui/primitives.css';
import { createBridgeClient } from './bridge-client';
import { createFreezeRecorder } from './freeze-recorder';
import { detectHostLightTheme, isAllowedHostUrl, isAntigravityHostPage } from './host-dom';
import { ModuleRegistry, type RuntimeContext, type RuntimeEventBus, type RuntimeEventName } from './module';
import { createPulseStore } from './pulse-store';
import { createDomScheduler } from './scheduler';

const TOKENS_STYLE_ID = 'slate-v2-tokens';
const CHROME_STYLE_ID = 'slate-v2-chrome';
const OVERLAYS_STYLE_ID = 'slate-v2-overlays';
const FEATURES_STYLE_ID = 'slate-v2-features';

const ROOT_ATTRS = [
  'data-slate-v2',
  'data-slate-v2-theme',
  'data-slate-v2-density',
  'data-slate-v2-corners',
  'data-slate-v2-serif',
  'data-slate-v2-sidebar',
  'data-slate-v2-sb-compact',
  'data-slate-v2-overview',
  'data-slate-v2-unfold',
  'data-slate-v2-focus',
  'data-slate-v2-tables',
  'data-slate-v2-composer',
  'data-slate-v2-pulse',
  'data-slate-v2-home',
  'data-slate-v2-perf',
  'data-slate-v2-win-blur',
  'data-slate-v2-ov-stealth',
  'data-slate-v2-chat-veil',
] as const;

const THEME_ATTR_FILTER = ['class', 'style', 'data-theme', 'data-agy-theme'];

interface SlateInitPayload {
  config?: Partial<SlateConfig>;
  codeHash?: string;
}

export interface SlateRuntimeHandle {
  version: string;
  codeHash: string;
  getConfig(): SlateConfig;
  applyConfig(patch: Partial<SlateConfig>): SlateConfig;
  openOverlay(id: Exclude<OverlayId, null>): void;
  getActiveModules(): string[];
  destroy(): void;
}

let pendingBootCleanup: (() => void) | null = null;

function cancelPendingBoot(): void {
  if (!pendingBootCleanup) return;
  pendingBootCleanup();
  pendingBootCleanup = null;
}

function scheduleBootOnReady(): void {
  if (pendingBootCleanup) return;
  const onReady = (): void => {
    cancelPendingBoot();
    const win = window as unknown as Record<string, unknown>;
    const latest = win.__SLATE_V2_INIT__ as SlateInitPayload | undefined;
    bootSlateV2(latest?.config, latest?.codeHash);
  };
  document.addEventListener('DOMContentLoaded', onReady, { once: true });
  pendingBootCleanup = () => {
    document.removeEventListener('DOMContentLoaded', onReady);
  };
}

function injectStyle(id: string, css: string): HTMLStyleElement {
  document.getElementById(id)?.remove();
  const el = document.createElement('style');
  el.id = id;
  el.textContent = css;
  (document.head ?? document.documentElement).appendChild(el);
  return el;
}

function readWindowActive(): boolean {
  if (document.hidden) return false;
  return typeof document.hasFocus === 'function' ? document.hasFocus() : true;
}

function setAttrIfChanged(root: HTMLElement, name: string, value: string): void {
  if (root.getAttribute(name) !== value) root.setAttribute(name, value);
}

function syncWinBlurAttr(windowActive: boolean): void {
  const root = document.documentElement;
  if (!windowActive) {
    setAttrIfChanged(root, 'data-slate-v2-win-blur', '1');
  } else if (root.hasAttribute('data-slate-v2-win-blur')) {
    root.removeAttribute('data-slate-v2-win-blur');
  }
}

function syncRootAttrs(config: SlateConfig, isLight: boolean, windowActive: boolean): void {
  const root = document.documentElement;
  setAttrIfChanged(root, 'data-slate-v2', '1');
  setAttrIfChanged(root, 'data-slate-v2-theme', isLight ? 'light' : 'dark');
  setAttrIfChanged(root, 'data-slate-v2-density', config.density);
  setAttrIfChanged(root, 'data-slate-v2-corners', config.cornerStyle);
  setAttrIfChanged(root, 'data-slate-v2-serif', config.chatFont === 'serif' ? '1' : '0');
  setAttrIfChanged(root, 'data-slate-v2-sidebar', config.sidebarPolish ? '1' : '0');
  setAttrIfChanged(root, 'data-slate-v2-sb-compact', config.sidebarCompact ? '1' : '0');
  setAttrIfChanged(root, 'data-slate-v2-overview', config.flatOverview ? '1' : '0');
  setAttrIfChanged(root, 'data-slate-v2-unfold', config.alwaysOpenChat ? '1' : '0');
  setAttrIfChanged(root, 'data-slate-v2-focus', config.suppressFocusRing ? '1' : '0');
  setAttrIfChanged(root, 'data-slate-v2-tables', config.cleanTables ? '1' : '0');
  setAttrIfChanged(root, 'data-slate-v2-composer', config.claudeComposer ? '1' : '0');
  setAttrIfChanged(root, 'data-slate-v2-pulse', config.pulse ? '1' : '0');
  setAttrIfChanged(root, 'data-slate-v2-home', config.homeLayout);
  if (config.perfGuard) {
    setAttrIfChanged(root, 'data-slate-v2-perf', '1');
  } else if (root.hasAttribute('data-slate-v2-perf')) {
    root.removeAttribute('data-slate-v2-perf');
  }
  syncWinBlurAttr(windowActive);
}

function clearRootAttrs(): void {
  const root = document.documentElement;
  for (const attr of ROOT_ATTRS) {
    root.removeAttribute(attr);
  }
}

function createEventBus(): { bus: RuntimeEventBus; clear(): void } {
  const listeners = new Map<RuntimeEventName, Set<(detail?: unknown) => void>>();
  const bus: RuntimeEventBus = {
    emit(name, detail) {
      const set = listeners.get(name);
      if (!set) return;
      for (const cb of Array.from(set)) {
        try {
          cb(detail);
        } catch {
          void 0;
        }
      }
    },
    on(name, cb) {
      let set = listeners.get(name);
      if (!set) {
        set = new Set();
        listeners.set(name, set);
      }
      set.add(cb);
      return () => {
        set?.delete(cb);
        if (set && set.size === 0) listeners.delete(name);
      };
    },
  };
  return {
    bus,
    clear: () => {
      listeners.clear();
    },
  };
}

export function bootSlateV2(initConfig?: Partial<SlateConfig>, codeHash?: string): SlateRuntimeHandle | null {
  if (!isAllowedHostUrl()) return null;
  if (!document.body) {
    scheduleBootOnReady();
    return null;
  }
  cancelPendingBoot();
  if (!isAntigravityHostPage()) return null;

  const win = window as unknown as Record<string, unknown>;
  const resolvedHash = codeHash ?? '';
  const existing = win[RUNTIME_GLOBAL] as SlateRuntimeHandle | undefined;
  if (existing) {
    if (resolvedHash && existing.codeHash === resolvedHash) {
      if (initConfig) existing.applyConfig(initConfig);
      return existing;
    }
    try {
      existing.destroy();
    } catch {
      void 0;
    }
  }

  let config = sanitizeConfig(initConfig);
  let isLight = detectHostLightTheme();
  let windowActive = readWindowActive();
  let localWriteSeq = 0;
  let resizeTimer: number | null = null;
  let destroyed = false;

  const configListeners = new Set<(cfg: SlateConfig) => void>();
  const themeListeners = new Set<(light: boolean) => void>();
  const activeListeners = new Set<(active: boolean) => void>();
  const eventBus = createEventBus();

  const tokensStyle = injectStyle(TOKENS_STYLE_ID, tokensCss);
  const chromeStyle = injectStyle(CHROME_STYLE_ID, hostChromeCss);
  const overlaysStyle = injectStyle(OVERLAYS_STYLE_ID, hostOverlaysCss);
  const featuresStyle = injectStyle(FEATURES_STYLE_ID, hostFeaturesCss);
  syncRootAttrs(config, isLight, windowActive);

  const scheduler = createDomScheduler();
  const bridge = createBridgeClient();
  const portal = createPortal(tokensCss, primitivesCss);
  portal.syncHostState(isLight, config.density, config.cornerStyle);

  const subscribeWindowActive = (cb: (active: boolean) => void): (() => void) => {
    activeListeners.add(cb);
    return () => {
      activeListeners.delete(cb);
    };
  };

  const pulseStore = createPulseStore(scheduler, () => windowActive, subscribeWindowActive);
  const freezeRecorder = createFreezeRecorder({
    scheduler,
    bridge,
    isWindowActive: () => windowActive,
    subscribeWindowActive,
  });

  const registry = new ModuleRegistry();
  registry.register(createPerfGuardModule());
  registry.register(createSidebarOverviewModule());
  registry.register(createIconsModule());
  registry.register(createPulseModule());
  registry.register(createMemoryModule());
  registry.register(createSettingsModule());
  registry.register(createWorkbenchModule());
  registry.register(createExecVizModule());
  registry.register(createContextMenuModule());
  registry.register(createHomeStudioModule());
  registry.register(createMdReaderModule());
  registry.register(createMascotsModule());

  const applyConfig = (patch: Partial<SlateConfig>): SlateConfig => {
    if (destroyed) return config;
    const prevDensity = config.density;
    const prevCorners = config.cornerStyle;
    localWriteSeq += 1;
    config = mergeConfig(config, patch);
    syncRootAttrs(config, isLight, windowActive);
    portal.syncHostState(isLight, config.density, config.cornerStyle);
    registry.sync(config, ctx);
    if (config.density !== prevDensity || config.cornerStyle !== prevCorners) {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        if (!destroyed) window.dispatchEvent(new Event('resize'));
      }, 0);
    }
    for (const cb of Array.from(configListeners)) {
      try {
        cb(config);
      } catch {
        void 0;
      }
    }
    return config;
  };

  const updateConfig = async (patch: Partial<SlateConfig>): Promise<SlateConfig> => {
    const next = applyConfig(patch);
    const writeSeq = localWriteSeq;
    const res = await bridge.setConfig(patch);
    if (!destroyed && writeSeq === localWriteSeq && res.ok && res.data) {
      return applyConfig(res.data);
    }
    return next;
  };

  const ctx: RuntimeContext = {
    getConfig: () => config,
    updateConfig,
    subscribeConfig: (cb) => {
      configListeners.add(cb);
      return () => {
        configListeners.delete(cb);
      };
    },
    scheduler,
    bridge,
    portal,
    pulseStore,
    events: eventBus.bus,
    getLanguage: () => resolveLanguage(config.language),
    showToast: (message, tone) => {
      if (!destroyed) portal.showToast(message, tone);
    },
    isLightTheme: () => isLight,
    subscribeTheme: (cb) => {
      themeListeners.add(cb);
      return () => {
        themeListeners.delete(cb);
      };
    },
    isWindowActive: () => windowActive,
    subscribeWindowActive,
  };

  const scheduleThemeSync = (): void => {
    if (destroyed) return;
    scheduler.schedule<boolean>({
      id: 'core:theme',
      read: detectHostLightTheme,
      write: (next) => {
        if (destroyed || next === isLight) return;
        isLight = next;
        syncRootAttrs(config, isLight, windowActive);
        portal.syncHostState(isLight, config.density, config.cornerStyle);
        for (const cb of Array.from(themeListeners)) {
          try {
            cb(isLight);
          } catch {
            void 0;
          }
        }
      },
    });
  };

  const setWindowActive = (next: boolean): void => {
    if (next === windowActive) return;
    windowActive = next;
    syncWinBlurAttr(windowActive);
    for (const cb of Array.from(activeListeners)) {
      try {
        cb(windowActive);
      } catch {
        void 0;
      }
    }
  };

  const onVisibilityChange = (): void => {
    setWindowActive(readWindowActive());
  };

  const onFocus = (): void => {
    setWindowActive(!document.hidden);
  };

  const onBlur = (): void => {
    setWindowActive(false);
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('focus', onFocus);
  window.addEventListener('blur', onBlur);

  const themeObserver = new MutationObserver(scheduleThemeSync);
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: THEME_ATTR_FILTER,
  });
  themeObserver.observe(document.body, {
    attributes: true,
    attributeFilter: THEME_ATTR_FILTER,
  });

  scheduler.start();
  freezeRecorder.start();
  registry.sync(config, ctx);

  const initSeq = localWriteSeq;
  void bridge.getConfig().then((res) => {
    if (destroyed || localWriteSeq !== initSeq || !res.ok || !res.data) return;
    applyConfig(res.data);
  });

  const handle: SlateRuntimeHandle = {
    version: typeof __SLATE_V2_VERSION__ === 'string' ? __SLATE_V2_VERSION__ : '2.0.0',
    codeHash: resolvedHash,
    getConfig: () => config,
    applyConfig,
    openOverlay: (id) => {
      if (!destroyed) portal.open(id);
    },
    getActiveModules: () => registry.getActiveIds(),
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
        resizeTimer = null;
      }
      cancelPendingBoot();
      themeObserver.disconnect();
      scheduler.cancel('core:theme');
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      registry.destroyAll();
      pulseStore.destroy();
      freezeRecorder.destroy();
      scheduler.stop();
      portal.destroy();
      bridge.destroy();
      eventBus.clear();
      tokensStyle.remove();
      chromeStyle.remove();
      overlaysStyle.remove();
      featuresStyle.remove();
      clearRootAttrs();
      configListeners.clear();
      themeListeners.clear();
      activeListeners.clear();
      if (win[RUNTIME_GLOBAL] === handle) {
        delete win[RUNTIME_GLOBAL];
      }
    },
  };

  win[RUNTIME_GLOBAL] = handle;
  return handle;
}

if (isAllowedHostUrl()) {
  if (document.body) {
    const win = window as unknown as Record<string, unknown>;
    const init = win.__SLATE_V2_INIT__ as SlateInitPayload | undefined;
    bootSlateV2(init?.config, init?.codeHash);
  } else {
    scheduleBootOnReady();
  }
}
