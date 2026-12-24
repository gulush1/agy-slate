import { createElement } from 'preact';
import type { RuntimeContext, SlateModule } from '../../core/module';
import {
  createLineIconSvg,
  mountSidebarOverlayButton,
  type SidebarButtonHandle,
} from '../../core/sidebar-button';
import { MemoryModalView } from './MemoryView';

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

export function createMemoryModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let btnHandle: SidebarButtonHandle | null = null;

  return {
    id: 'memory',
    isEnabled: (cfg) => cfg.memory,
    mount(runtimeCtx) {
      ctx = runtimeCtx;
      ctx.portal.registerView('memory', ({ onClose }) =>
        createElement(MemoryModalView, { bridge: runtimeCtx.bridge, onClose }),
      );
      btnHandle = mountSidebarOverlayButton(runtimeCtx, {
        id: 'memory',
        label: 'Memory',
        title: 'Memory (Alt+Shift+M)',
        shortcutKey: 'm',
        overlayId: 'memory',
        createIcon: createMemoryIcon,
        beforeButtonId: 'settings',
      });
    },
    destroy() {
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
