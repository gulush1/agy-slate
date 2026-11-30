<div align="center">

<img src="assets/logo.svg" width="88" height="88" alt="Obsidian Prism Logo" />

# Obsidian Prism

**Modular Optical UI, Workbench Enhancements & Telemetry Suite for Antigravity**

Four adaptive palettes · 512K context vial & quota telemetry · Reasoning effort slider · Inline Git diff · Omni file viewer · Studio analytics · Pixel companions

<p>
  <img src="https://img.shields.io/badge/Version-1.0.8--beta.2-0f172a?style=flat-square" alt="Version 1.0.8-beta.2" />
  <img src="https://img.shields.io/badge/Node-%3E%3D22.0.0-1e293b?style=flat-square" alt="Node >= 22" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0-2563eb?style=flat-square" alt="License: GPL-3.0" /></a>
  <a href="./NOTICE"><img src="https://img.shields.io/badge/Attribution-Required%20(NOTICE)-8b5cf6?style=flat-square" alt="Attribution Required" /></a>
</p>

</div>

> **Non-Affiliation Disclaimer**
>
> **Obsidian Prism is an independent open-source project and is not affiliated with or endorsed by Google LLC.** References to "Antigravity" and "Google" are strictly for compatibility identification.

---

## Highlights

- **Four Adaptive Palettes**: Dark (`obsidian`, `warm`) and Daylight (`crystal`, `alabaster`) themes with automatic host/OS theme sync, 5 accent tones (`follow`, `cobalt`, `iris`, `amber`, `mono`), 3 corner profiles, and 4 monospace font presets.
- **512K Context Vial & Dual-Window Quota Telemetry**: Live context breakdown, cache hit ratios, main vs. subagent token split, and 5-hour / weekly quota depletion forecasts with automatic external-plugin yield.
- **Reasoning Effort Slider**: Integrated model-selector effort slider with persistent per-model effort memory and Orchestrator crystal indicator.
- **Omni Streaming File Viewer & Inline Diff**: Loopback-only (`127.0.0.1`) HTTP `206 Range` gateway for large media, PDF, CSV/TSV/JSONL, HTML sandboxes, and fonts, paired with zero-DOM-mutation `CSS.highlights` link activation and inline Git diff previews.
- **Workbench & Stream Choreography**: 5-stage `CSS.highlights` stream ink fade-in, smooth caret tracking, sticky code headers, manual long-code folding, conversation rail outline (`Alt+↑` / `Alt+↓`), and `/btw` context-menu actions.
- **On-Demand Micro-Kernel & Zero-Dependency Bundler**: `cdp.js` compiles CSS and JS with zero external dependencies, content-addressed `.bundle-cache.json`, and `< 10 ms` live config refresh across 6 isolated CDP channels (English & Russian UI localization).

---

## Quick Start

### Install as Native Antigravity Plugin (Recommended)

```bash
git clone https://github.com/RMvdesi/obsidian-prism.git
cd obsidian-prism

# Build style.css, sync to ~/.gemini/config/plugins/obsidian-prism, prune stale files, and start daemon
npm run install:plugin

# Verify installation and sidecar daemon status
node tools/install-plugin.cjs --status
```

Once installed, open **Settings → Appearance → Obsidian Prism** inside Antigravity to customize palettes, typography, companions, and modules.

> **Note for `Antigravity v2.33.0+`:** Antigravity requires `--remote-debugging-port=0` to expose its local `127.0.0.1` DevTools port. `install:plugin` and the sidecar daemon automatically maintain shortcut flags and offer a one-time graceful relaunch prompt if Antigravity starts bare after an in-app update.

---

## CLI Commands

| Command | Description |
| :--- | :--- |
| `npm run build:css` | Lint and compile modular `src/styles/*.css` sources into compact LF-only `style.css` |
| `npm run install:plugin` | Build CSS, deploy plugin to `~/.gemini/config/plugins/obsidian-prism` (pruning stale files), and start the sidecar daemon |
| `npm test` | Run the Node.js (`node --test`) regression, bundler, and security test suite |
| `npm run inject` | One-shot CDP injection into currently open Antigravity windows (dev/preview only) |
| `npm run watch` | Standalone dev file-watcher (`inject.js --watch`) with live CSS/JS/config hot-reload |
| `npm run daemon` | Run the background sidecar daemon (`sidecars/daemon/main.mjs`) in foreground |
| `npm run remove` | Stop daemon/watcher processes and cleanly restore native Antigravity DOM (`--purge-data` also clears caches/telemetry) |
| `npm run clean:legacy` | Clean legacy historical `app.asar` markers without touching host logic |

---

## Architecture & 6-Channel Delivery Map

### Single Source of Truth (`lib/manifest.cjs`)

All runtime part ordering, deferred modules, synced root files/directories, preserved user-data entries, and live channel names are defined once in [`lib/manifest.cjs`](./lib/manifest.cjs) and consumed by `cdp.js` and `tools/install-plugin.cjs`.

### Live CDP Channels (6 Total)

| Channel | Builder in `cdp.js` | Trigger / Lifecycle | Payload Scope |
| :--- | :--- | :--- | :--- |
| **Ch1 `main`** | `buildInjectExpression` / `buildConfigRefreshExpression` | Eager on host window attach + `< 10 ms` config refresh | `style.css` + 12 core runtime parts (`ui-runtime.js` micro-kernel, telemetry vial bridge, effort slider, workbench enhancer, stream choreography, smooth caret, `/btw` menu) |
| **Ch2 `omni`** | `buildOmniClientExpression` | When `omniModule !== 'off'` | `vendor/omni-viewer/omni-client.js` + loopback `OmniServer` RPC bridge (`__agPrismOmniCall`) |
| **Ch6 `inlineDiff`** | `buildInlineDiffInjectExpression` | On host window attach | `vendor/inline-diff/inline-diff-client.js` + Git diff RPC bridge (`__agPrismInlineDiffCall`) |
| **Ch9 `settings`** | `buildSettingsChannelExpression` | On-demand when Settings opens (`request-settings-panel`) | `i18n-locales.js` (full EN/RU table) + `assets/brand-mark-svg.js` + `settings-panel.js` (`0 B` in Ch1) |
| **Ch10 `mascot`** | `buildMascotChannelExpression` | When `mascot !== 'off'` | `dual-mascot-rig.js` pixel companion rig (`0 B` when `mascot: "off"`) |
| **Ch12 `homeStudio`** | `buildHomeStudioChannelExpression` | When `homeLayout === 'studio'` / `request-home-studio-panel` | `home-studio-panel.js` Studio overview & model analytics dashboard |

### Repository Layout

```text
obsidian-prism/
├── plugin.json                     # Antigravity native plugin manifest
├── package.json                    # Scripts (build:css, install:plugin, test, inject, remove)
├── config.example.json             # Validated live settings template
├── lib/
│   └── manifest.cjs                # Single source of truth (Ch1 parts, deferred modules, sync manifest)
├── src/styles/                     # Modular CSS sources compiled by tools/build-css.cjs -> style.css
├── style.css                       # Compiled & CSSOM-linted stylesheet
├── cdp.js                          # Zero-dependency LZSS/JS bundler, .bundle-cache.json & 6 channel builders
├── inject.js / remove.js           # One-shot / dev-watch injector & clean DOM/daemon teardown CLI
├── ui-runtime.js                   # Ch1 frontend micro-kernel & CSSOM flattener
├── usage-core.js / i18n-core.js    # Quota math & EN/RU locale normalizer
├── i18n-locales.js                 # EN/RU UI string table (runtime slice in Ch1, full table in Ch9)
├── animated-icons.js               # Micro-animated UI icons
├── model-glyph-crystal.js          # Model badges & Orchestrator crystal bar
├── smooth-caret.js                 # Read/write-separated smooth editor caret
├── context-menu-btw.js             # Conversation context menu & /btw shortcuts
├── stream-choreography.js          # CSS.highlights 5-stage stream fade-in
├── host-workbench-enhancer.js      # Sidecar theme bridge, code folding & rail outline
├── pulse-vial-bridge.js            # 512K context vial & quota popover bridge
├── settings-panel.js               # Ch9 Appearance settings accordion & JSON backup/restore
├── dual-mascot-rig.js              # Ch10 pixel companions (Crab, Cat, Whale)
├── home-studio-panel.js            # Ch12 Studio analytics dashboard
├── assets/                         # Brand vector mark (logo.svg, brand-mark-svg.js)
├── sidecars/daemon/                # Persistent CDP sidecar daemon (main.mjs, sidecar.json)
├── tools/                          # build-css.cjs, install-plugin.cjs, patch-asar.cjs
├── vendor/                         # Adapted upstream modules (effort-slider, inline-diff, omni-viewer, pulse-dashboard)
└── test/                           # Automated Node.js test suite (*.test.mjs)
```

---

## License & Upstream Credits

**Obsidian Prism** (`Copyright (C) 2026 RMvdesi`) is licensed under **[GNU General Public License v3.0 (`GPL-3.0-only`)](./LICENSE)** with required attribution notices under GPL-3.0 Section 7 in **[`NOTICE`](./NOTICE)**.

Adapted MIT-licensed upstream components (full notices in [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)):
1. **[0DNANCY/agy-claude-style](https://github.com/0DNANCY/agy-claude-style)** — `MIT License`, `Copyright (c) 2026 0DNANCY`
2. **[ATtacK030130/antigrative-dashboard](https://github.com/ATtacK030130/antigrative-dashboard)** (`v0.9.1`) — `MIT License`, `Copyright (c) 2026 AG Pulse contributors`
3. **[LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider](https://github.com/LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider)** — `MIT License`, `Copyright (c) 2026 LLYSH-HANNARI`
