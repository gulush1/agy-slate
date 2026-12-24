# Slate v2 (`slate-v2`)

Clean, native-theme, 300Hz-safe optical UI layer & micro-widgets for Google Antigravity (`2.40–2.41+`).

## Architecture Highlights
- **Native Antigravity themes own all colors:** Zero `!important` palette overrides. Optional matte presets ship in `themes/slate-dark.json` and `themes/slate-light.json` (WCAG AA `>= 4.5:1`). Switching any native Antigravity theme immediately re-themes host chrome, Pulse, Memory, and Settings uniformly.
- **Single 4px geometric scale (`src/tokens/tokens.css`):** One `density` control (`compact` / `comfortable` / `spacious`) updates chat gutters, composer edges, sidebar rows, Overview rows, tables, controls, and modal spacing together.
- **One Preact UI kit (`src/ui/kit/` + `src/ui/primitives.css`):** Settings, Memory, and Pulse render inside a single Shadow DOM portal (`#slate-v2-portal`) sharing `tokens.css` + `primitives.css` via `adoptedStyleSheets` (`0` DOM nodes & `0ms` idle cost when closed).
- **300Hz discipline:** Single `DomScheduler` (`src/core/scheduler.ts`) with strict `read()` -> `write()` phasing, typing/tooltip mutation filtering, AG 2.41.1 `:has()` stylesheet purge (`src/features/perf-guard/`), and 100% GPU-composited `transform: translate3d` pixel mascots (`src/features/mascots/`).
- **Automated design-system linter:** `npm run lint:design` enforces `0` `:has()`, `0` `backdrop-filter`, `0` stray colors, strict radius/z-index tokens, CSS budget caps, and theme WCAG AA contrast.

## Commands
```bash
npm run check           # typecheck + lint:design + build + test
npm run build           # bundle dist/runtime.js & dist/slate-v2-daemon.mjs
npm run lint:design     # run automated design-system & theme contrast linter
npm test                # run Node native test suite

# Dev testing against a running Antigravity instance (isolated from legacy agy-slate)
npm run inject          # one-shot inject
npm run dev             # watch + live hot-reload
npm run remove          # clean teardown from all open windows

# Plugin install into ~/.gemini/config/plugins/slate-v2 (does not touch legacy agy-slate)
npm run install:plugin
npm run uninstall:plugin
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for all six non-negotiable engineering laws.
