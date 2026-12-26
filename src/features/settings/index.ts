import { createElement, render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { HOST_SEL } from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';
import { resolveLanguage } from '../../shared/i18n';
import tokensCss from '../../tokens/tokens.css';
import primitivesCss from '../../ui/primitives.css';
import { attachSlateShadowStyles } from '../../ui/shadow-styles';
import { SettingsInlineCard, SettingsModalView } from './SettingsView';

const NATIVE_HOST_ID = 'slate-v2-native-settings';
const SETTINGS_JOB_ID = 'settings:native-mount';
const SETTINGS_DIALOG_SEL = '[role="dialog"]:not(#slate-v2-portal)';
const SETTINGS_ROOT_SEL = `${HOST_SEL.settingsMainScroller}, ${SETTINGS_DIALOG_SEL}`;
const APPEARANCE_TITLE_RE =
  /^(appearance|внешний вид|оформление|外观|外觀|外観|외관|apariencia|apparence|darstellung)$/i;

interface AppearanceTarget {
  panel: HTMLElement;
  lastSection: HTMLElement | null;
}

interface SettingsPortalHostProps {
  ctx: RuntimeContext;
  onClose: () => void;
}

interface SettingsInlineHostProps {
  ctx: RuntimeContext;
  version: string;
}

function isSettingsShortcut(event: KeyboardEvent): boolean {
  return (
    event.altKey &&
    event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.repeat &&
    (event.code === 'KeyS' || event.key.toLowerCase() === 's')
  );
}

function syncInlineHostAttrs(host: HTMLElement, cfg: SlateConfig, isLight: boolean): void {
  host.setAttribute('data-inline', '1');
  host.setAttribute('data-slate-v2-theme', isLight ? 'light' : 'dark');
  host.setAttribute('data-slate-v2-density', cfg.density);
  host.setAttribute('data-slate-v2-corners', cfg.cornerStyle);
}

function isOutsideNativeHost(el: Element): boolean {
  return el.id !== NATIVE_HOST_ID && el.closest(`#${NATIVE_HOST_ID}`) === null;
}

function findTopLevelSections(panel: HTMLElement): HTMLElement[] {
  const spaceCandidates = Array.from(panel.querySelectorAll<HTMLElement>('div.space-y-2')).filter(
    isOutsideNativeHost,
  );
  const topSpace = spaceCandidates.filter((el) => {
    let parent = el.parentElement;
    while (parent && parent !== panel) {
      if (parent.matches('div.space-y-2')) return false;
      parent = parent.parentElement;
    }
    return true;
  });
  if (topSpace.length > 0) return topSpace;
  const cardCandidates = Array.from(panel.querySelectorAll<HTMLElement>('.agy-card')).filter(
    isOutsideNativeHost,
  );
  return cardCandidates.filter((el) => {
    let parent = el.parentElement;
    while (parent && parent !== panel) {
      if (parent.classList.contains('agy-card')) return false;
      parent = parent.parentElement;
    }
    return true;
  });
}

function findAppearanceTarget(): AppearanceTarget | null {
  const scrollers = document.querySelectorAll<HTMLElement>(HOST_SEL.settingsMainScroller);
  const roots = scrollers.length > 0
    ? Array.from(scrollers)
    : Array.from(document.querySelectorAll<HTMLElement>(SETTINGS_DIALOG_SEL));

  for (const root of roots) {
    if (!root.isConnected || root.closest('#slate-v2-portal, [hidden], [inert], [aria-hidden="true"]') !== null) continue;
    const headings = root.querySelectorAll<HTMLElement>('h1, h2');
    for (const heading of headings) {
      if (!isOutsideNativeHost(heading)) continue;
      if (heading.closest('[hidden], [inert], [aria-hidden="true"]') !== null) continue;
      const text = (heading.textContent ?? '').trim();
      if (!APPEARANCE_TITLE_RE.test(text)) continue;
      const panel = heading.closest<HTMLElement>('div.p-6') ?? heading.parentElement?.parentElement ?? null;
      if (!panel || panel === document.body || panel === document.documentElement) continue;
      if (panel.closest('[hidden], [inert], [aria-hidden="true"]') !== null) continue;
      if (!root.contains(panel) && !panel.contains(root)) continue;
      const sections = findTopLevelSections(panel);
      return {
        panel,
        lastSection: sections.length > 0 ? (sections[sections.length - 1] ?? null) : null,
      };
    }
  }
  return null;
}

function nodeTouchesSettings(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  return node.matches(SETTINGS_ROOT_SEL) || node.querySelector(SETTINGS_ROOT_SEL) !== null;
}

function SettingsPortalHost({ ctx, onClose }: SettingsPortalHostProps) {
  const [config, setConfig] = useState<SlateConfig>(() => ctx.getConfig());

  useEffect(() => {
    setConfig(ctx.getConfig());
    return ctx.subscribeConfig(setConfig);
  }, [ctx]);

  return createElement(SettingsModalView, {
    config,
    lang: resolveLanguage(config.language),
    bridge: ctx.bridge,
    onUpdate: (patch) => {
      void ctx.updateConfig(patch);
    },
    onNotify: (message, tone) => {
      ctx.showToast(message, tone);
    },
    onClose,
  });
}

function SettingsInlineHost({ ctx, version }: SettingsInlineHostProps) {
  const [config, setConfig] = useState<SlateConfig>(() => ctx.getConfig());

  useEffect(() => {
    setConfig(ctx.getConfig());
    return ctx.subscribeConfig(setConfig);
  }, [ctx]);

  return createElement(SettingsInlineCard, {
    config,
    lang: resolveLanguage(config.language),
    version,
    bridge: ctx.bridge,
    defaultExpanded: true,
    onUpdate: (patch) => {
      void ctx.updateConfig(patch);
    },
    onNotify: (message, tone) => {
      ctx.showToast(message, tone);
    },
  });
}

export function createSettingsModule(): SlateModule {
  const version = typeof __SLATE_V2_VERSION__ === 'string' ? __SLATE_V2_VERSION__ : '2.0.0';
  let ctx: RuntimeContext | null = null;
  let unsubMutation: (() => void) | null = null;
  let unsubConfig: (() => void) | null = null;
  let unsubTheme: (() => void) | null = null;
  let detachObserver: MutationObserver | null = null;
  let mountedHost: HTMLElement | null = null;
  let mountedShadowMount: HTMLDivElement | null = null;
  let mountedPanel: HTMLElement | null = null;
  let observedParent: HTMLElement | null = null;

  const stopDetachObserver = (): void => {
    detachObserver?.disconnect();
    detachObserver = null;
    observedParent = null;
  };

  const unmountNative = (): void => {
    stopDetachObserver();
    unsubConfig?.();
    unsubConfig = null;
    unsubTheme?.();
    unsubTheme = null;
    if (mountedShadowMount) {
      render(null, mountedShadowMount);
      mountedShadowMount = null;
    }
    if (mountedHost) {
      mountedHost.remove();
      mountedHost = null;
    }
    mountedPanel = null;
  };

  const watchParentDetach = (parent: HTMLElement): void => {
    if (observedParent === parent && detachObserver) return;
    stopDetachObserver();
    observedParent = parent;
    detachObserver = new MutationObserver(() => {
      if (mountedHost && !mountedHost.isConnected) {
        unmountNative();
      }
    });
    detachObserver.observe(parent, { childList: true, subtree: false });
  };

  const mountNative = (runtimeCtx: RuntimeContext, target: AppearanceTarget): void => {
    const stale = document.querySelectorAll(`#${NATIVE_HOST_ID}`);
    for (const node of stale) {
      if (node !== mountedHost) node.remove();
    }

    if (!mountedHost) {
      const host = document.createElement('div');
      host.id = NATIVE_HOST_ID;
      host.className = 'sv2-native-settings space-y-2';
      host.setAttribute('data-ag-no-i18n', '');
      host.setAttribute('translate', 'no');
      host.setAttribute('data-no-translate', 'true');
      host.setAttribute('data-ag-localization-skip', 'true');
      syncInlineHostAttrs(host, runtimeCtx.getConfig(), runtimeCtx.isLightTheme());

      const shadow = host.attachShadow({ mode: 'open' });
      attachSlateShadowStyles(shadow, tokensCss, primitivesCss);
      const shadowMount = document.createElement('div');
      shadow.appendChild(shadowMount);
      render(createElement(SettingsInlineHost, { ctx: runtimeCtx, version }), shadowMount);

      mountedHost = host;
      mountedShadowMount = shadowMount;
      unsubConfig = runtimeCtx.subscribeConfig((cfg) => {
        if (mountedHost) syncInlineHostAttrs(mountedHost, cfg, runtimeCtx.isLightTheme());
      });
      unsubTheme = runtimeCtx.subscribeTheme((isLight) => {
        if (mountedHost) syncInlineHostAttrs(mountedHost, runtimeCtx.getConfig(), isLight);
      });
    } else {
      syncInlineHostAttrs(mountedHost, runtimeCtx.getConfig(), runtimeCtx.isLightTheme());
    }

    const host = mountedHost;
    mountedPanel = target.panel;
    const { lastSection, panel } = target;
    const desiredParent = lastSection?.parentElement ?? panel;
    const needsMove = lastSection
      ? host.parentElement !== desiredParent || host.previousElementSibling !== lastSection
      : host.parentElement !== panel;

    if (needsMove) {
      stopDetachObserver();
      if (lastSection) {
        lastSection.insertAdjacentElement('afterend', host);
      } else {
        panel.appendChild(host);
      }
    }

    if (host.parentElement) {
      watchParentDetach(host.parentElement);
    }
  };

  const syncNative = (): void => {
    if (!ctx) return;
    if (mountedHost && !mountedHost.isConnected) {
      unmountNative();
    }
    const target = findAppearanceTarget();
    if (!target) {
      if (mountedHost) unmountNative();
      return;
    }
    mountNative(ctx, target);
  };

  const scheduleSync = (): void => {
    if (!ctx) return;
    ctx.scheduler.schedule({
      id: SETTINGS_JOB_ID,
      write: syncNative,
    });
  };

  const shouldSyncOnMutations = (records: MutationRecord[]): boolean => {
    if (mountedHost && !mountedHost.isConnected) return true;
    if (mountedPanel && !mountedPanel.isConnected) return true;
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      if (!rec) continue;
      const target = rec.target instanceof Element ? rec.target : rec.target.parentElement;
      if (
        target &&
        (target.closest(HOST_SEL.autoscrollViewport) !== null ||
          target.closest(HOST_SEL.sidebar) !== null ||
          target.closest(`#${NATIVE_HOST_ID}`) !== null)
      ) {
        continue;
      }
      if (target && target.closest(SETTINGS_ROOT_SEL)) return true;
      if (rec.type === 'childList') {
        for (let j = 0; j < rec.addedNodes.length; j += 1) {
          const n = rec.addedNodes[j];
          if (n && nodeTouchesSettings(n)) return true;
        }
        for (let j = 0; j < rec.removedNodes.length; j += 1) {
          const n = rec.removedNodes[j];
          if (n && nodeTouchesSettings(n)) return true;
        }
      }
    }
    return false;
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!ctx || !isSettingsShortcut(event)) return;
    event.preventDefault();
    event.stopPropagation();
    ctx.portal.toggle('settings');
  };

  return {
    id: 'settings',
    isEnabled: () => true,
    mount(runtimeCtx) {
      ctx = runtimeCtx;
      ctx.portal.registerView('settings', ({ onClose }) =>
        createElement(SettingsPortalHost, { ctx: runtimeCtx, onClose }),
      );
      window.addEventListener('keydown', onKeyDown, true);
      unsubMutation = ctx.scheduler.onMutation(SETTINGS_JOB_ID, (records) => {
        if (shouldSyncOnMutations(records)) scheduleSync();
      });
      scheduleSync();
    },
    destroy() {
      window.removeEventListener('keydown', onKeyDown, true);
      unsubMutation?.();
      unsubMutation = null;
      if (ctx) {
        ctx.scheduler.cancel(SETTINGS_JOB_ID);
      }
      unmountNative();
      for (const stale of document.querySelectorAll(`#${NATIVE_HOST_ID}`)) {
        stale.remove();
      }
      if (ctx) {
        if (ctx.portal.getActive() === 'settings') {
          ctx.portal.close();
        }
        ctx.portal.unregisterView('settings');
        ctx = null;
      }
    },
  };
}
