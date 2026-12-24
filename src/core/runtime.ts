import { createMascotsModule } from '../features/mascots';
import { createMemoryModule } from '../features/memory';
import { createPerfGuardModule } from '../features/perf-guard';
import { createPulseModule } from '../features/pulse';
import { createSettingsModule } from '../features/settings';
import { createSidebarOverviewModule } from '../features/sidebar-overview';
import { mergeConfig, sanitizeConfig, type SlateConfig } from '../shared/config';
import { RUNTIME_GLOBAL } from '../shared/protocol';
import hostChromeCss from '../styles/host-chrome.css';
import tokensCss from '../tokens/tokens.css';
import { createPortal, type OverlayId } from '../ui/portal';
import primitivesCss from '../ui/primitives.css';
import { createBridgeClient } from './bridge-client';
import { detectHostLightTheme, isAllowedHostUrl, isAntigravityHostPage } from './host-dom';
import { ModuleRegistry, type RuntimeContext } from './module';
import { createDomScheduler } from './scheduler';

const TOKENS_STYLE_ID = 'slate-v2-tokens';
const CHROME_STYLE_ID = 'slate-v2-chrome';

const ROOT_ATTRS = [
  'data-slate-v2',
  'data-slate-v2-theme',
  'data-slate-v2-density',
  'data-slate-v2-serif',
  'data-slate-v2-sidebar',
  'data-slate-v2-overview',
  'data-slate-v2-focus',
  'data-slate-v2-tables',
  'data-slate-v2-pulse',
  'data-slate-v2-perf',
] as const;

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

function syncRootAttrs(config: SlateConfig, isLight: boolean): void {
  const root = document.documentElement;
  root.setAttribute('data-slate-v2', '1');
  root.setAttribute('data-slate-v2-theme', isLight ? 'light' : 'dark');
  root.setAttribute('data-slate-v2-density', config.density);
  root.setAttribute('data-slate-v2-serif', config.chatFont === 'serif' ? '1' : '0');
  root.setAttribute('data-slate-v2-sidebar', config.sidebarPolish ? '1' : '0');
  root.setAttribute('data-slate-v2-overview', config.flatOverview ? '1' : '0');
  root.setAttribute('data-slate-v2-focus', config.suppressFocusRing ? '1' : '0');
  root.setAttribute('data-slate-v2-tables', config.cleanTables ? '1' : '0');
  root.setAttribute('data-slate-v2-pulse', config.pulse ? '1' : '0');
  if (config.perfGuard) {
    root.setAttribute('data-slate-v2-perf', '1');
  } else {
    root.removeAttribute('data-slate-v2-perf');
  }
}

function clearRootAttrs(): void {
  const root = document.documentElement;
  for (const attr of ROOT_ATTRS) {
    root.removeAttribute(attr);
  }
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
  let destroyed = false;

  const configListeners = new Set<(cfg: SlateConfig) => void>();
  const themeListeners = new Set<(light: boolean) => void>();
  const activeListeners = new Set<(active: boolean) => void>();

  const tokensStyle = injectStyle(TOKENS_STYLE_ID, tokensCss);
  const chromeStyle = injectStyle(CHROME_STYLE_ID, hostChromeCss);
  syncRootAttrs(config, isLight);

  const scheduler = createDomScheduler();
  const bridge = createBridgeClient();
  const portal = createPortal(tokensCss, primitivesCss);
  portal.syncHostState(isLight, config.density);

  const registry = new ModuleRegistry();
  registry.register(createPerfGuardModule());
  registry.register(createSidebarOverviewModule());
  registry.register(createPulseModule());
  registry.register(createMemoryModule());
  registry.register(createSettingsModule());
  registry.register(createMascotsModule());

  const applyConfig = (patch: Partial<SlateConfig>): SlateConfig => {
    if (destroyed) return config;
    const prevDensity = config.density;
    localWriteSeq += 1;
    config = mergeConfig(config, patch);
    syncRootAttrs(config, isLight);
    portal.syncHostState(isLight, config.density);
    registry.sync(config, ctx);
    if (config.density !== prevDensity) {
      window.dispatchEvent(new Event('resize'));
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
    isLightTheme: () => isLight,
    subscribeTheme: (cb) => {
      themeListeners.add(cb);
      return () => {
        themeListeners.delete(cb);
      };
    },
    isWindowActive: () => windowActive,
    subscribeWindowActive: (cb) => {
      activeListeners.add(cb);
      return () => {
        activeListeners.delete(cb);
      };
    },
  };

  const syncTheme = (): void => {
    const next = detectHostLightTheme();
    if (next === isLight) return;
    isLight = next;
    syncRootAttrs(config, isLight);
    portal.syncHostState(isLight, config.density);
    for (const cb of Array.from(themeListeners)) {
      try {
        cb(isLight);
      } catch {
        void 0;
      }
    }
  };

  const setWindowActive = (next: boolean): void => {
    if (next === windowActive) return;
    windowActive = next;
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

  scheduler.start();
  scheduler.onMutation('core:theme', syncTheme);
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
      cancelPendingBoot();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      registry.destroyAll();
      scheduler.stop();
      portal.destroy();
      bridge.destroy();
      tokensStyle.remove();
      chromeStyle.remove();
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
