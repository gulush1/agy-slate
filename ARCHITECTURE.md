# Slate v2 — Architecture & Design System Invariants

> Single source of truth for `agy-slate-v2`. Every module, style, and component MUST obey these laws. Violations are rejected automatically by `npm run lint:design` (`tools/lint-design-system.mjs`) and `npm test`.

## 1. Core Architectural Laws (Non-Negotiable)

### Law 1 — Native Antigravity Themes Own All Colors
- Slate v2 **NEVER** overrides host color palettes via `!important` CSS hacks or `data-ag-cs-palette` attribute matrices.
- Optional built-in presets live as official Antigravity native themes in `themes/slate-dark.json` and `themes/slate-light.json` (Settings -> Appearance -> Preset).
- Every color in Slate v2 (`tokens.css`, `host-chrome.css`, `primitives.css`, Preact modals, Pulse, Memory, Settings) derives strictly from native Antigravity CSS variables:
  `--background`, `--foreground`, `--sidebar`, `--card`, `--border`, `--card-border`, `--primary`, `--primary-foreground`, `--secondary`, `--secondary-foreground`, `--muted`, `--muted-foreground`, `--success`, `--warning`, `--error`, `--link`.
- **Hard ban:** Zero hardcoded `#hex`, `rgb(...)`, or `rgba(...)` literals outside `src/tokens/tokens.css`, `themes/*.json`, and mascot pixel palettes (`src/features/mascots/atlas.ts`).
- Switching Antigravity's native theme immediately and uniformly re-themes the host window, Pulse, Memory, Settings, and every future widget.

### Law 2 — Single Geometric Scale (Change Once, Updates Everywhere)
- Every spacing, padding, gap, height, radius, font size, transition duration, and z-index comes from **one** file: `src/tokens/tokens.css`.
- **4px physical grid (Windows 1.25x DPI crispness):**
  - Spacing: `--sl-s-1: 4px`, `--sl-s-2: 8px`, `--sl-s-3: 12px`, `--sl-s-4: 16px`, `--sl-s-5: 20px`, `--sl-s-6: 24px`.
  - **Unified Chat & Column Rhythm** (change ONE token -> updates prose, user bubbles, tables, code blocks, composer, and attachments together):
    - `--sl-chat-max-w`: reading column max width
    - `--sl-chat-px`: uniform horizontal gutter inside chat & composer
    - `--sl-chat-gap`: uniform vertical spacing between turns/blocks
  - **Unified Row Geometry** (identical across Sidebar, Overview, Settings, Memory):
    - `--sl-row-h: 32px`, `--sl-row-px: 10px`, `--sl-row-gap: 8px`
  - **Concentric Radii:** `--sl-r-xs: 4px`, `--sl-r-sm: 6px`, `--sl-r-md: 8px`, `--sl-r-lg: 12px`, `--sl-r-pill: 999px` (outer `12px` - padding `4px` = inner `8px`; no `5px`/`7px`/`9px`/`11px`).
  - **Typography:** `--sl-text-xs: 11px`, `--sl-text-sm: 12px`, `--sl-text-md: 13px`, `--sl-text-base: 14px`; zero `font-weight` boldening on hover/selection states.
  - **Motion:** `--sl-dur-fast: 100ms`, `--sl-dur-base: 140ms`, `--sl-ease: cubic-bezier(.2, 0, 0, 1)`.
  - **Z-index (5 levels):** `--sl-z-sticky: 20`, `--sl-z-dropdown: 100`, `--sl-z-panel: 200`, `--sl-z-modal: 500`, `--sl-z-toast: 600`.
- **Hard ban:** Components and host styles MUST use `var(--sl-*)` for radii, z-index, durations, and semantic colors.

### Law 3 — One Unified Preact UI Kit Inside One Shadow DOM Portal
- All overlay UIs (Settings modal, Memory modal, Pulse detail popover) render inside a **single** Shadow DOM host `#slate-v2-portal` mounted on `document.body`.
- **Zero idle cost:** When no overlay is open, the Preact portal renders `null` (`0` inner DOM nodes, `0` observers, `0ms` frame work).
- **Shared styles via `adoptedStyleSheets`:** `tokens.css` and `primitives.css` are compiled into `CSSStyleSheet` instances shared directly with the portal's `ShadowRoot`. Host CSS variables pierce the Shadow boundary natively.
- **Strict component reuse:** Feature views (`SettingsView`, `MemoryView`, `PulsePopover`) MUST compose exclusively from `src/ui/kit/` primitives (`Dialog`, `Row`, `Button`, `Switch`, `Segmented`, `Input`, `Tabs`, `Badge`, `Divider`, `Popover`, `EmptyState`, `ProgressBar`). No per-feature custom modal chrome or parallel CSS namespaces.
- **No useless buttons:** No `Close` (`[X]` when Esc/backdrop suffices; subtle header close icon only inside modal header), no manual `Refresh` on auto-updating panels.

### Law 4 — 300Hz Performance Budget (<= 3.2ms/frame)
- **Zero `:has()`** in any CSS file (enforced by linter).
- **Zero `backdrop-filter`** in any CSS file (enforced by linter).
- **CSS ceiling:** `host-chrome.css` MUST stay <= 250 rules and <= 25 KB (vs 1,361 rules / 244 KB in v1). No `data-*` attribute combinations on `<html>` that trigger full-tree Blink style recalc on toggles.
- **Single `DomScheduler`:** Exactly ONE central `MutationObserver` in the injected runtime.
  - Explicitly ignores mutations originating inside `[data-testid="agent-input-box"]` (0 work during typing!).
  - Strict 2-phase `read()` -> `write()` batching to guarantee zero Forced Synchronous Layout (FSL).
  - **Zero** permanent `requestAnimationFrame` loops.
- **Module contract:** Every runtime feature implements:
  ```ts
  export interface SlateModule {
    readonly id: string;
    isEnabled(config: SlateConfig): boolean;
    mount(ctx: RuntimeContext): void;
    update?(config: SlateConfig): void;
    destroy(): void;
  }
  ```
  Disabled modules are never mounted — zero listeners, zero DOM nodes, zero timers.
- **Mascots 300Hz rule:** Pre-rendered static pixel sprites (offscreen/data-URI or single lightweight layer), pure CSS `steps()` or event-driven low-Hz state transitions, **completely paused** when `document.hidden` or offscreen.

### Law 5 — Clean Isolation & Safe Coexistence
- Distinct runtime namespace (`window.__slateV2`), CDP binding (`__slateV2Bridge`), style IDs (`#slate-v2-*`), and portal ID (`#slate-v2-portal`) so v2 can be developed and tested cleanly without corrupting legacy `agy-slate`.

### Law 6 — Architectural Fixes Only & Zero Code Duplication
- **Fix root causes inside the owning system — NEVER layer band-aids:**
  - Styling/spacing bug -> fix the single token in `src/tokens/tokens.css` or shared primitive in `src/ui/primitives.css` / `src/ui/kit/`, NEVER add a per-view override, inline style, or `!important` patch.
  - DOM/300Hz bug -> fix `src/core/scheduler.ts` or `src/core/host-dom.ts` so every feature benefits uniformly, NEVER spawn a side `MutationObserver`, local `rAF`, or ad-hoc `setTimeout` retry inside a feature.
  - Data/protocol/security bug -> fix the shared contract (`src/shared/*`, `src/daemon/*`) and add a regression test in `test/*.test.mjs`.
- **Zero duplication across modules:**
  - Shared DOM selectors & queries live ONLY in `src/core/host-dom.ts`.
  - Shared UI primitives (`Dialog`, `Popover`, `Row`, `Stack`, `Split`, `Button`, `Switch`, `Segmented`, `Tabs`, `Input`, `TextArea`, `Card`, `Section`, `Badge`, `Dot`, `Divider`, `ProgressBar`, `EmptyState`) live ONLY in `src/ui/kit/` — feature views NEVER emit raw layout/chrome HTML with duplicated classes or custom widgets.
  - Shared atomic file IO, formatting, and config/token utilities live in `src/shared/` — NEVER copy-paste helper functions between `src/daemon/`, `src/features/`, and `tools/`.
- **Blast-radius discipline:** Every fix MUST pass `npm run check` (`typecheck` + `lint:design` + `build` + `test`) and preserve every existing invariant so fixing one issue never breaks another subsystem.

## 2. Package Layout

```text
agy-slate-v2/
├── plugin.json
├── themes/
│   ├── slate-dark.json              # Native AG dark preset (optional)
│   └── slate-light.json             # Native AG light preset (optional)
├── assets/
│   └── logo.svg
├── src/
│   ├── shared/
│   │   ├── config.ts                # Typed SlateConfig schema + defaults + validator
│   │   └── protocol.ts              # Typed host <-> daemon bridge messages
│   ├── tokens/
│   │   └── tokens.css               # Single Source of Truth (scales + native AG var bindings)
│   ├── styles/
│   │   └── host-chrome.css          # Minimal host geometry, Lora serif, flat Overview, focus-ring kill
│   ├── ui/
│   │   ├── primitives.css           # Unified UI kit styles (.sl-*)
│   │   ├── portal.tsx               # Single Shadow DOM Preact portal + adoptedStyleSheets
│   │   └── kit/                     # Reusable Preact primitives (Dialog, Row, Button, Switch, ...)
│   ├── core/
│   │   ├── module.ts                # SlateModule interface + ModuleRegistry
│   │   ├── scheduler.ts             # Single DomScheduler (read/write phases, typing-safe filter)
│   │   ├── bridge-client.ts         # Typed page -> daemon RPC over __slateV2Bridge
│   │   ├── host-dom.ts              # Verified AG 2.40-2.41 selectors & safe DOM helpers
│   │   └── runtime.ts               # Entry point (boot, config sync, hot-reload, clean destroy)
│   ├── features/
│   │   ├── perf-guard/              # AG 2.41 adoptedStyleSheets :has() purge, 0s transition, batch unfold
│   │   ├── sidebar-overview/        # Sidebar dot alignment, flat Overview sync
│   │   ├── pulse/                   # Minimal context + quota fetcher + compact trigger + Preact popover
│   │   ├── memory/                  # Memory modal (Preact + kit) via daemon Memory HTTP bridge
│   │   ├── settings/                # Minimal Settings modal (Preact + kit)
│   │   └── mascots/                 # Lightweight pixel mascots (atlas + CSS steps / event-driven)
│   └── daemon/
│       ├── cdp.ts                   # Minimal WebSocket CDP client & DevToolsActivePort discovery
│       ├── memory-client.ts         # Talks to memory plugin HTTP API (api.json) safely
│       ├── config-store.ts          # Atomic config.json read/write
│       └── main.ts                  # Sidecar daemon (--once / --watch / --remove)
├── tools/
│   ├── build.mjs                    # esbuild bundler (runtime.js + daemon.mjs + CSS lint)
│   ├── lint-design-system.mjs       # Enforces Laws 1-4 mechanically
│   └── install-plugin.mjs           # Safe plugin installer & Windows shortcut helper
└── test/
    ├── design-system.test.mjs       # CSS/token/selector/budget invariants
    ├── config-protocol.test.mjs     # Config schema & bridge serialization
    └── runtime-smoke.test.mjs       # VM boot, module lifecycle, perf-guard & scheduler tests
```
