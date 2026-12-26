import { clamp } from './math';

export type ChatFont = 'serif' | 'sans';
export type DensityScale = 'compact' | 'comfortable' | 'spacious';
export type CornerStyle = 'sharp' | 'balanced' | 'soft';
export type HomeLayout = 'studio' | 'classic' | 'off';
export type UiLanguage = 'auto' | 'en' | 'ru' | 'zh';
export type LinkTarget = 'builtin' | 'external';
export type MascotSpecies = 'c' | 'k' | 'w';

export interface SlateConfig {
  chatFont: ChatFont;
  density: DensityScale;
  cornerStyle: CornerStyle;
  homeLayout: HomeLayout;
  language: UiLanguage;
  claudeComposer: boolean;
  flatOverview: boolean;
  sidebarPolish: boolean;
  sidebarCompact: boolean;
  alwaysOpenChat: boolean;
  cleanTables: boolean;
  suppressFocusRing: boolean;
  perfGuard: boolean;
  icons: boolean;
  pulse: boolean;
  contextMenu: boolean;
  mdReader: boolean;
  linkTarget: LinkTarget;
  workbench: boolean;
  execViz: boolean;
  memory: boolean;
  autoUpdate: boolean;
  mascots: MascotSpecies[];
  mascotDozeMs: number;
}

const CHAT_FONTS = new Set<string>(['serif', 'sans']);
const DENSITY_SCALES = new Set<string>(['compact', 'comfortable', 'spacious']);
const CORNER_STYLES = new Set<string>(['sharp', 'balanced', 'soft']);
const HOME_LAYOUTS = new Set<string>(['studio', 'classic', 'off']);
const UI_LANGUAGES = new Set<string>(['auto', 'en', 'ru', 'zh']);
const LINK_TARGETS = new Set<string>(['builtin', 'external']);
const MASCOT_SPECIES = new Set<string>(['c', 'k', 'w']);
const MAX_MASCOTS = 3;
const MIN_DOZE_MS = 10000;
const MAX_DOZE_MS = 600000;

type BooleanConfigKey = keyof Pick<
  SlateConfig,
  | 'claudeComposer'
  | 'flatOverview'
  | 'sidebarPolish'
  | 'sidebarCompact'
  | 'alwaysOpenChat'
  | 'cleanTables'
  | 'suppressFocusRing'
  | 'perfGuard'
  | 'icons'
  | 'pulse'
  | 'contextMenu'
  | 'mdReader'
  | 'workbench'
  | 'execViz'
  | 'memory'
  | 'autoUpdate'
>;

const BOOLEAN_KEYS: ReadonlyArray<BooleanConfigKey> = [
  'claudeComposer',
  'flatOverview',
  'sidebarPolish',
  'sidebarCompact',
  'alwaysOpenChat',
  'cleanTables',
  'suppressFocusRing',
  'perfGuard',
  'icons',
  'pulse',
  'contextMenu',
  'mdReader',
  'workbench',
  'execViz',
  'memory',
  'autoUpdate',
];

export const DEFAULT_CONFIG: Readonly<SlateConfig> = Object.freeze<SlateConfig>({
  chatFont: 'serif',
  density: 'comfortable',
  cornerStyle: 'balanced',
  homeLayout: 'studio',
  language: 'auto',
  claudeComposer: true,
  flatOverview: true,
  sidebarPolish: true,
  sidebarCompact: false,
  alwaysOpenChat: true,
  cleanTables: true,
  suppressFocusRing: true,
  perfGuard: true,
  icons: true,
  pulse: true,
  contextMenu: true,
  mdReader: true,
  linkTarget: 'builtin',
  workbench: true,
  execViz: true,
  memory: true,
  autoUpdate: true,
  mascots: ['c', 'k'],
  mascotDozeMs: 45000,
});

export function sanitizeConfigPatch(raw: unknown): Partial<SlateConfig> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }
  const rec = raw as Record<string, unknown>;
  const patch: Partial<SlateConfig> = {};

  if (typeof rec.chatFont === 'string' && CHAT_FONTS.has(rec.chatFont)) {
    patch.chatFont = rec.chatFont as ChatFont;
  }
  if (typeof rec.density === 'string' && DENSITY_SCALES.has(rec.density)) {
    patch.density = rec.density as DensityScale;
  }
  if (typeof rec.cornerStyle === 'string' && CORNER_STYLES.has(rec.cornerStyle)) {
    patch.cornerStyle = rec.cornerStyle as CornerStyle;
  }
  if (typeof rec.homeLayout === 'string' && HOME_LAYOUTS.has(rec.homeLayout)) {
    patch.homeLayout = rec.homeLayout as HomeLayout;
  }
  if (typeof rec.language === 'string' && UI_LANGUAGES.has(rec.language)) {
    patch.language = rec.language as UiLanguage;
  }
  if (typeof rec.linkTarget === 'string' && LINK_TARGETS.has(rec.linkTarget)) {
    patch.linkTarget = rec.linkTarget as LinkTarget;
  }

  for (const key of BOOLEAN_KEYS) {
    const value = rec[key];
    if (typeof value === 'boolean') {
      patch[key] = value;
    }
  }

  if (patch.alwaysOpenChat === undefined && typeof rec.autoUnfoldWorkedFor === 'boolean') {
    patch.alwaysOpenChat = rec.autoUnfoldWorkedFor;
  }

  if (Array.isArray(rec.mascots)) {
    const unique: MascotSpecies[] = [];
    for (const item of rec.mascots) {
      if (
        typeof item === 'string' &&
        MASCOT_SPECIES.has(item) &&
        !unique.includes(item as MascotSpecies)
      ) {
        unique.push(item as MascotSpecies);
        if (unique.length >= MAX_MASCOTS) {
          break;
        }
      }
    }
    if (rec.mascots.length === 0 || unique.length > 0) {
      patch.mascots = unique;
    }
  }

  if (typeof rec.mascotDozeMs === 'number' && Number.isFinite(rec.mascotDozeMs)) {
    patch.mascotDozeMs = clamp(Math.round(rec.mascotDozeMs), MIN_DOZE_MS, MAX_DOZE_MS);
  }

  return patch;
}

export function sanitizeConfig(raw: unknown): SlateConfig {
  return mergeConfig(DEFAULT_CONFIG, sanitizeConfigPatch(raw));
}

export function mergeConfig(base: SlateConfig, patch: Partial<SlateConfig>): SlateConfig {
  const clean = sanitizeConfigPatch(patch);
  return {
    ...base,
    ...clean,
    mascots: clean.mascots ? [...clean.mascots] : [...base.mascots],
  };
}
