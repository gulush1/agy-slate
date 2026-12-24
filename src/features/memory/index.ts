import { createElement } from 'preact';
import type { RuntimeContext, SlateModule } from '../../core/module';
import {
  createLineIconSvg,
  mountSidebarOverlayButton,
  type SidebarButtonHandle,
} from '../../core/sidebar-button';
import { MemoryModalView } from './MemoryView';

const HEALTH_TIMEOUT_MS = 3000;

const createMemoryIcon = (): SVGSVGElement =>
  createLineIconSvg([
    {
      tag: 'ellipse',
      attrs: {
        cx: '8',
        cy: '4',
        rx: '5',
        ry: '2',
        stroke: 'currentColor',
        'stroke-width': '1.5',
        'stroke-linejoin': 'round',
      },
    },
    {
      tag: 'path',
      attrs: {
        d: 'M3 4v8c0 1.1 2.24 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.24 2 5 2s5-.9 5-2',
        stroke: 'currentColor',
        'stroke-width': '1.5',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      },
    },
  ]);

function isMemoryShortcut(event: KeyboardEvent): boolean {
  return (
    event.altKey &&
    event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.repeat &&
    (event.code === 'KeyM' || event.key.toLowerCase() === 'm')
  );
}

export function createMemoryModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let btnHandle: SidebarButtonHandle | null = null;
  let fallbackKeyAttached = false;
  let mountSeq = 0;

  const onFallbackKeyDown = (event: KeyboardEvent): void => {
    if (!ctx || btnHandle || !isMemoryShortcut(event)) return;
    event.preventDefault();
    event.stopPropagation();
    ctx.portal.toggle('memory');
  };

  const attachFallbackKey = (): void => {
    if (fallbackKeyAttached) return;
    window.addEventListener('keydown', onFallbackKeyDown, true);
    fallbackKeyAttached = true;
  };

  const detachFallbackKey = (): void => {
    if (!fallbackKeyAttached) return;
    window.removeEventListener('keydown', onFallbackKeyDown, true);
    fallbackKeyAttached = false;
  };

  return {
    id: 'memory',
    isEnabled: (cfg) => cfg.memory,
    mount(runtimeCtx) {
      ctx = runtimeCtx;
      mountSeq += 1;
      const seq = mountSeq;
      ctx.portal.registerView('memory', ({ onClose }) =>
        createElement(MemoryModalView, {
          bridge: runtimeCtx.bridge,
          onClose,
          onToast: (message, tone) => {
            runtimeCtx.showToast(message, tone);
          },
        }),
      );
      attachFallbackKey();
      void runtimeCtx.bridge
        .memoryRequest({ method: 'GET', path: '/api/health', timeoutMs: HEALTH_TIMEOUT_MS })
        .then((res) => {
          if (seq !== mountSeq || ctx !== runtimeCtx || !res.ok || btnHandle) return;
          detachFallbackKey();
          btnHandle = mountSidebarOverlayButton(runtimeCtx, {
            id: 'memory',
            label: 'Memory',
            title: 'Memory (Alt+Shift+M)',
            shortcutKey: 'm',
            overlayId: 'memory',
            createIcon: createMemoryIcon,
          });
        })
        .catch(() => {
          void 0;
        });
    },
    destroy() {
      mountSeq += 1;
      detachFallbackKey();
      btnHandle?.destroy();
      btnHandle = null;
      if (ctx) {
        if (ctx.portal.getActive() === 'memory') {
          ctx.portal.close();
        }
        ctx.portal.unregisterView('memory');
        ctx = null;
      }
    },
  };
}
