import { createElement } from 'preact';
import type { RuntimeContext, SlateModule } from '../../core/module';
import {
  mountSidebarOverlayButton,
  type SidebarButtonHandle,
} from '../../core/sidebar-button';
import { MemoryModalView } from './MemoryView';

const HEALTH_TIMEOUT_MS = 3000;
const SVG_NS = 'http://www.w3.org/2000/svg';

function createMemoryIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const ellipse = document.createElementNS(SVG_NS, 'ellipse');
  ellipse.setAttribute('cx', '12');
  ellipse.setAttribute('cy', '5');
  ellipse.setAttribute('rx', '8.5');
  ellipse.setAttribute('ry', '2.8');

  const body = document.createElementNS(SVG_NS, 'path');
  body.setAttribute('d', 'M3.5 5v14a8.5 2.8 0 0 0 17 0V5');

  const mid = document.createElementNS(SVG_NS, 'path');
  mid.setAttribute('d', 'M3.5 12a8.5 2.8 0 0 0 17 0');

  svg.append(ellipse, body, mid);
  return svg;
}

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
