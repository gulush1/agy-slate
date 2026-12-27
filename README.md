# Slate (`agy-slate`)

Clean, native-theme UI polish, 300Hz performance guard, and modular widgets for Google Antigravity (`2.40–2.43+`).

## Quick Install

### One-Line Auto-Install (Recommended)

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/gulush1/agy-slate/main/install.ps1 | iex
```

**macOS / Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/gulush1/agy-slate/main/install.sh | bash
```

Both installers download the latest GitHub Release, verify `SHA256SUMS.txt`, and install to `~/.gemini/config/plugins/agy-slate`. On Windows, `install.ps1` also installs Node.js LTS via `winget` if missing and patches Antigravity shortcuts with `--remote-debugging-port=0` (use `& ([scriptblock]::Create((irm https://raw.githubusercontent.com/gulush1/agy-slate/main/install.ps1))) -NoShortcutPatch` to skip).

**Uninstall:**
```powershell
# Windows (PowerShell) — also restores patched shortcuts
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/gulush1/agy-slate/main/install.ps1))) -Uninstall
```
```bash
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/gulush1/agy-slate/main/install.sh | bash -s -- --uninstall
```

## Features
- **Native-theme UI polish:** Zero `!important` palette overrides. Native Antigravity themes own all colors; optional matte presets ship in `themes/slate-dark.json` and `themes/slate-light.json` (WCAG AA `>= 4.5:1`).
- **300Hz `perf-guard`:** Single `DomScheduler` with strict `read()` -> `write()` phasing, typing/tooltip mutation filtering, virtualized sidebar overscan, and AG 2.41.1+ `:has()` stylesheet purge.
- **Pulse context & quota:** Compact context ring and popover tracking token usage and quota without background layout churn.
- **Memory modal:** Fast in-app browser and editor for workspace/global memory inside a shared Shadow DOM portal (`#slate-v2-portal`).
- **Markdown reader:** Clean distraction-free reader modal for rendered markdown artifacts and docs.
- **Swarm Overview:** Embedded live overview of active swarm workers and normalized model names.
- **Home Studio:** Clean landing-page refinements tuned to a single 4px geometric density scale.
- **Mascots:** GPU-composited (`transform: translate3d`) pixel mascots with zero idle layout cost.
- **Zero-restart GitHub auto-updates:** Self-updating plugin package carrying `package.json` and `tools/install-plugin.mjs` with atomic `--target` replacement and one-time `slate-v2` -> `agy-slate` config/telemetry migration.

## Manual / Source Install

### From GitHub Release
1. Download and extract the latest release zip (`agy-slate-v*.zip`) from [Releases](https://github.com/gulush1/agy-slate/releases).
2. Run:
   ```bash
   node tools/install-plugin.mjs --install
   ```
3. Enable **Slate** (`customization://agy-slate`) in Antigravity Customizations / Plugins.

### From Source
```bash
git clone https://github.com/gulush1/agy-slate.git
cd agy-slate
npm ci
npm run check
node tools/install-plugin.mjs --install
```

On Windows, optionally pass `--patch-shortcuts` to add `--remote-debugging-port=0` to Antigravity shortcuts (tracked for clean reversal via `--restore-shortcuts` or `--uninstall`).

Existing `config.json` and `telemetry/freezes.jsonl` from legacy `~/.gemini/config/plugins/slate-v2` are migrated automatically on first default install when not already present in `~/.gemini/config/plugins/agy-slate`.

## Development Commands
```bash
npm run check           # typecheck + lint:design + build + test
npm run build           # bundle dist/runtime.js & dist/agy-slate-daemon.mjs
npm run lint:design     # run design-system & theme contrast linter
npm test                # run Node native test suite
npm run freezes -- --host  # inspect host freeze telemetry

# Live dev against a running Antigravity instance
npm run inject          # one-shot inject
npm run dev             # watch + hot-reload
npm run remove          # clean teardown

# Plugin management
npm run install:plugin
npm run uninstall:plugin
```

## License
GNU General Public License v3.0 — see [LICENSE](LICENSE).
