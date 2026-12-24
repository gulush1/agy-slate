import type { SlateConfig } from '../shared/config';
import type { ResolvedLang } from '../shared/i18n';
import type { PortalController, ToastTone } from '../ui/portal';
import type { BridgeClient } from './bridge-client';
import type { PulseStore } from './pulse-store';
import type { DomScheduler } from './scheduler';

export type RuntimeEventName = 'files-changed' | 'stream-done' | 'context-high';

export interface RuntimeEventBus {
  emit(name: RuntimeEventName, detail?: unknown): void;
  on(name: RuntimeEventName, cb: (detail?: unknown) => void): () => void;
}

export interface RuntimeContext {
  getConfig(): SlateConfig;
  updateConfig(patch: Partial<SlateConfig>): Promise<SlateConfig>;
  subscribeConfig(cb: (cfg: SlateConfig) => void): () => void;
  scheduler: DomScheduler;
  bridge: BridgeClient;
  portal: PortalController;
  pulseStore: PulseStore;
  events: RuntimeEventBus;
  getLanguage(): ResolvedLang;
  showToast(message: string, tone?: ToastTone): void;
  isLightTheme(): boolean;
  subscribeTheme(cb: (isLight: boolean) => void): () => void;
  isWindowActive(): boolean;
  subscribeWindowActive(cb: (active: boolean) => void): () => void;
}

export interface SlateModule {
  readonly id: string;
  isEnabled(config: SlateConfig): boolean;
  mount(ctx: RuntimeContext): void;
  update?(config: SlateConfig): void;
  destroy(): void;
}

export class ModuleRegistry {
  private readonly modules = new Map<string, SlateModule>();
  private readonly active = new Set<string>();

  register(mod: SlateModule): void {
    this.modules.set(mod.id, mod);
  }

  sync(config: SlateConfig, ctx: RuntimeContext): void {
    for (const [id, mod] of this.modules) {
      const enabled = mod.isEnabled(config);
      const mounted = this.active.has(id);
      if (enabled && !mounted) {
        try {
          mod.mount(ctx);
          this.active.add(id);
        } catch {
          this.active.delete(id);
          try {
            mod.destroy();
          } catch {
            void 0;
          }
        }
      } else if (enabled && mounted) {
        try {
          mod.update?.(config);
        } catch {
          void 0;
        }
      } else if (!enabled && mounted) {
        this.active.delete(id);
        try {
          mod.destroy();
        } catch {
          void 0;
        }
      }
    }
  }

  destroyAll(): void {
    const ids = Array.from(this.active).reverse();
    this.active.clear();
    for (const id of ids) {
      const mod = this.modules.get(id);
      if (!mod) continue;
      try {
        mod.destroy();
      } catch {
        void 0;
      }
    }
  }

  getActiveIds(): string[] {
    return Array.from(this.active);
  }
}
