import { clamp } from './math';

export type ChatFont = 'serif' | 'sans';
export type DensityScale = 'compact' | 'comfortable' | 'spacious';
export type MascotSpecies = 'c' | 'k' | 'w';

export interface SlateConfig {
  chatFont: ChatFont;
  density: DensityScale;
  flatOverview: boolean;
  sidebarPolish: boolean;
  suppressFocusRing: boolean;
  cleanTables: boolean;
  perfGuard: boolean;
  autoUnfoldWorkedFor: boolean;
  pulse: boolean;
  memory: boolean;
  mascots: MascotSpecies[];
  mascotDozeMs: number;
}

const CHAT_FONTS = new Set<string>(['serif', 'sans']);
const DENSITY_SCALES = new Set<string>(['compact', 'comfortable', 'spacious']);
const MASCOT_SPECIES = new Set<string>(['c', 'k', 'w']);
const MAX_MASCOTS = 3;
const MIN_DOZE_MS = 10000;
const MAX_DOZE_MS = 600000;

const BOOLEAN_KEYS: ReadonlyArray<
  keyof Pick<
    SlateConfig,
    | 'flatOverview'
    | 'sidebarPolish'
    | 'suppressFocusRing'
    | 'cleanTables'
    | 'perfGuard'
    | 'autoUnfoldWorkedFor'
    | 'pulse'
    | 'memory'
  >
> = [
  'flatOverview',
  'sidebarPolish',
  'suppressFocusRing',
  'cleanTables',
  'perfGuard',
  'autoUnfoldWorkedFor',
  'pulse',
  'memory',
];

export const DEFAULT_CONFIG: Readonly<SlateConfig> = Object.freeze<SlateConfig>({
  chatFont: 'serif',
  density: 'comfortable',
  flatOverview: true,
  sidebarPolish: true,
  suppressFocusRing: true,
  cleanTables: true,
  perfGuard: true,
  autoUnfoldWorkedFor: true,
  pulse: true,
  memory: true,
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

  for (const key of BOOLEAN_KEYS) {
    const value = rec[key];
    if (typeof value === 'boolean') {
      patch[key] = value;
    }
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
