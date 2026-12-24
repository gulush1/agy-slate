# CLAUDE.md — Slate v2 (`agy-slate-v2`)

Clean, native-theme, 300Hz-safe UI layer for Google Antigravity (`2.40–2.41+`).

## Commands
- `npm run check` — full verification (`typecheck` + `lint:design` + `build` + `test`)
- `npm run build` — bundles `dist/runtime.js` and `dist/slate-v2-daemon.mjs`
- `npm run install:plugin` — deploys built plugin to `~/.gemini/config/plugins/slate-v2`
- `npm run lint:design` — enforces design-system & 300Hz CSS laws (0 `:has()`, 0 `backdrop-filter`, 0 hardcoded colors/radii outside `tokens.css`, rule/size caps)
- `npm test` — Node native test suite (`test/*.test.mjs`)

## Package Map
- `src/tokens/tokens.css` — single 4px geometric scale, density tiers, concentric `sharp|balanced|soft` corner scale, semantic native-AG theme tokens
- `src/styles/{host-chrome,host-overlays,host-features}.css` — modular host CSS (chat rail & always-open `Worked for` flatten, unified popups/menus/tooltips/toasts/dialogs/switches/segmented controls, feature embeds)
- `src/ui/{shadow-styles.ts,portal.tsx,primitives.css,kit/*}` — shared cached ShadowRoot stylesheets, `#slate-v2-portal` overlay & toast controller, unified Preact UI kit
- `src/shared/{config,protocol,i18n,math}.ts` — config schema + migrations, bridge DTOs, unified EN/RU/ZH i18n dictionary
- `src/core/{runtime,module,scheduler,bridge-client,host-dom,model-meta,pulse-store,sidebar-button}.ts` — single `DomScheduler`, shared `PulseStore`, brand model metadata, cached Redux/Fiber helpers
- `src/features/{perf-guard,sidebar-overview,icons,pulse,memory,settings,workbench,exec-viz,context-menu,home-studio,md-reader,mascots}/` — 12 isolated `SlateModule` features (no smooth caret, no effort slider)
- `src/daemon/{cdp,config-store,memory-client,swarm-reader,usage-rollup,file-reader,main}.ts` — main-frame-gated CDP bridge, async rollup, hardened local file reader, live hot-reload watcher

## Architecture Rules (Read `ARCHITECTURE.md` Before Editing)
1. **Native AG themes only:** Never hardcode colors (`#hex`/`rgb`/`rgba`) outside `src/tokens/tokens.css`, `themes/*.json`, and `src/features/mascots/atlas.ts`. Never override host theme palettes with `!important`.
2. **Single scale:** Every spacing, chat gutter, row height, radius, duration, and z-index must use `var(--sl-*)` from `src/tokens/tokens.css` (4px physical grid). Changing one token updates the entire UI consistently.
3. **One UI kit:** All modals/popovers (Settings, Memory, Pulse) live in `#slate-v2-portal` (Shadow DOM + Preact) and compose strictly from `src/ui/kit/` + `src/ui/primitives.css`.
4. **300Hz discipline:** Exactly 1 `DomScheduler` (`MutationObserver`), ignores typing inside `[data-testid="agent-input-box"]`, strict `read()` / `write()` batching, zero idle `rAF` loops, disabled modules never mount.
5. **Module boundary:** Every feature implements `SlateModule` (`isEnabled`, `mount`, `update`, `destroy`) and cleans up 100% of its listeners/DOM on `destroy()`.
6. **Architectural fixes only (zero band-aids & zero duplication):** Fix root causes inside the owning core system (`tokens.css`, `ui/kit`, `core/scheduler.ts`, `core/host-dom.ts`, `shared/*`), never add per-feature workarounds or duplicate helpers/selectors/UI chrome across modules. Every fix must keep `npm run check` green and add a regression test when fixing a bug.
