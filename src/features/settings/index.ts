import { createElement } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { RuntimeContext, SlateModule } from '../../core/module';
import {
  createLineIconSvg,
  mountSidebarOverlayButton,
  type SidebarButtonHandle,
} from '../../core/sidebar-button';
import type { SlateConfig } from '../../shared/config';
import { SettingsModalView } from './SettingsView';

interface SettingsPortalHostProps {
  ctx: RuntimeContext;
  onClose: () => void;
}

function SettingsPortalHost({ ctx, onClose }: SettingsPortalHostProps) {
  const [config, setConfig] = useState<SlateConfig>(() => ctx.getConfig());

  useEffect(() => {
    setConfig(ctx.getConfig());
    return ctx.subscribeConfig(setConfig);
  }, [ctx]);

  return createElement(SettingsModalView, {
    config,
    onUpdate: (patch) => {
      void ctx.updateConfig(patch);
    },
    onClose,
  });
}

const createSlateMarkIcon = (): SVGSVGElement =>
  createLineIconSvg([
    {
      tag: 'rect',
      attrs: {
        x: '2',
        y: '4',
        width: '7.5',
        height: '3',
        rx: '1.5',
        stroke: 'currentColor',
        'stroke-width': '1.5',
        'stroke-linejoin': 'round',
      },
    },
    {
      tag: 'circle',
      attrs: {
        cx: '12.5',
        cy: '5.5',
        r: '1.5',
        fill: 'currentColor',
      },
    },
    {
      tag: 'circle',
      attrs: {
        cx: '3.5',
        cy: '10.5',
        r: '1.5',
        stroke: 'currentColor',
        'stroke-width': '1.5',
        'stroke-linejoin': 'round',
      },
    },
    {
      tag: 'rect',
      attrs: {
        x: '6.5',
        y: '9',
        width: '7.5',
        height: '3',
        rx: '1.5',
        stroke: 'currentColor',
        'stroke-width': '1.5',
        'stroke-linejoin': 'round',
      },
    },
  ]);

export function createSettingsModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let btnHandle: SidebarButtonHandle | null = null;

  return {
    id: 'settings',
    isEnabled: () => true,
    mount(runtimeCtx) {
      ctx = runtimeCtx;
      ctx.portal.registerView('settings', ({ onClose }) =>
        createElement(SettingsPortalHost, { ctx: runtimeCtx, onClose }),
      );
      btnHandle = mountSidebarOverlayButton(runtimeCtx, {
        id: 'settings',
        label: 'Slate',
        ariaLabel: 'Slate settings',
        title: 'Slate v2 (Alt+Shift+S)',
        shortcutKey: 's',
        overlayId: 'settings',
        createIcon: createSlateMarkIcon,
        afterButtonId: 'memory',
      });
    },
    destroy() {
      btnHandle?.destroy();
      btnHandle = null;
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
