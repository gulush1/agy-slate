# Slate (`agy-slate`)

Matte optical UI, 512K live context monitor & flat Swarm workbench for Google Antigravity (`2.39–2.40+`).

[![CI](https://github.com/gulush1/agy-slate/actions/workflows/ci.yml/badge.svg)](https://github.com/gulush1/agy-slate/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/gulush1/agy-slate)](https://github.com/gulush1/agy-slate/releases)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-2563eb.svg)](./LICENSE)
[![Antigravity 2.39–2.40+](https://img.shields.io/badge/Antigravity-2.39--2.40%2B-1F1F1F)](#quick-install)
[![Node >=22](https://img.shields.io/badge/Node-%3E%3D22-303030)](#quick-install)

**English** · [简体中文](./README.zh-CN.md)

> **Non-Affiliation:** `Slate (agy-slate)` is an independent open-source project and is not affiliated with or endorsed by Google LLC.

---

## Preview

![Slate Overview, 512K Context & Flat Swarm](docs/assets/slate-overview.png)

![Slate Settings & SHA-256 Auto-Updates](docs/assets/slate-settings.png)

![Daylight Crystal Light Mode](docs/assets/slate-light.png)

---

## Key Features

- **Matte Dark & Light Palettes (`Claude Matte`, `Obsidian`, `Warm`, `Crystal`, `Alabaster`)** — Unified `#1F1F1F` / `#303030` dark surfaces with crisp light counterparts, zero stray outlines, synchronized `120ms` hover micro-interactions, and GPU alpha-mask shimmer with zero hover-shadow artifacts.
- **Overview Workbench + 512K Live Context & Flat Swarm** — Aligned Lucide section icons, vertical tree guides, and a direct daemon bridge for live token breakdown (`Messages` / `Tool output` / `System & rules` / `Free space`) with dynamic `75%` amber and `88%` red thresholds (works even when sidecar iframes are closed).
- **Reasoning Effort Slider, Inline Diff & Omni File Viewer** — Per-model effort switching inside the model menu, in-chat inline Git diff previews, rich Markdown reader with syntax highlighting and image carousels, and right-click `/compact`, `/learn`, and `/btw` side-question actions.
- **Zero-Restart GitHub Auto-Updates** — Built-in background daemon checks `gulush1/agy-slate` GitHub Releases, verifies `SHA256SUMS.txt` before applying, preserves user config, and hot-reloads the live Antigravity window without restarting Electron (toggleable + one-click check/install in Settings).
- **Multilingual UI (`English`, `Русский`, `简体中文`)** — Automatically detects your OS/host locale on startup or lets you switch manually anytime under **Settings → Appearance**.
- **Performance-First Architecture** — 30Hz paced animations, strict Ch1 bundle budget, zero `:has()` selectors, paused animations on window blur, and a built-in freeze flight recorder (`npm run freezes`).
- **Optional Memory Plugin Integration (`Memory` Sidebar + Modal)** — *Not bundled; auto-activates only when the separate local Antigravity `memory` plugin (`~/.gemini/config/plugins/memory`) is installed, and stays cleanly hidden otherwise.* Browse scopes, view rendered `Summary` alongside editable `MEMORY.md`, inspect topics, search across memory and past threads, and view walkthrough-style execution cards for `memory_save` / `memory_forget`.

---

## Quick Install

Requires **Node.js >= 22** and **Google Antigravity** (`2.39–2.40+`).

```bash
git clone https://github.com/gulush1/agy-slate.git
cd agy-slate
npm run install:plugin
```

`npm run install:plugin` compiles CSS, deploys the runtime to `~/.gemini/config/plugins/obsidian-prism`, starts the background sidecar daemon, and automatically patches Antigravity shortcuts with `--remote-debugging-port=0` so the CDP bridge can attach cleanly without modifying host application files.

- **Verify status:** `node tools/install-plugin.cjs --status`
- **Configure:** Open **Settings → Appearance** inside Antigravity (supports **English**, **Русский**, and **简体中文** UI — auto-detected from OS/host locale or switchable manually — alongside theme presets, modules, and update controls).
- **Uninstall:** `npm run remove` stops the daemon and restores the native Antigravity DOM (`npm run remove -- --purge-data` also removes saved config, caches, and telemetry).

---

## CLI Commands

| Command | Purpose |
| :--- | :--- |
| `npm run install:plugin` | Build CSS, sync plugin runtime, patch shortcut CDP flags, and start daemon |
| `npm run remove` | Stop daemon/watchers and restore native Antigravity DOM (`--purge-data` wipes local state) |
| `npm run build:css` | Lint and compile `src/styles/*.css` into compact LF-only `style.css` and deferred CSS bundles |
| `npm test` | Run the `node --test` unit, bundler, CSS integrity, and smoke suite |
| `npm run freezes` | Inspect frame drops, CLS, and long-animation-frame logs captured by the freeze flight recorder |
| `npm run inject` | One-shot CDP attach into open Antigravity windows (dev/preview) |
| `npm run watch` | Dev watcher with live CSS/JS/config hot-reload |
| `npm run daemon` | Run the sidecar daemon (`sidecars/daemon/main.mjs`) in foreground |
| `npm run clean:legacy` | Clean legacy historical `app.asar` markers without modifying host logic |

---

## Auto-Updates & Releasing

### Automatic Release Updates

The background daemon periodically checks [`gulush1/agy-slate` Releases](https://github.com/gulush1/agy-slate/releases) on startup and every 6 hours over an allowlisted HTTPS + redirect-checked path:

1. Verifies the release archive digest against `SHA256SUMS.txt` (fail-closed) and guards extraction against symlinks/path traversal.
2. Preserves user `config.json`, repo metadata, and telemetry data.
3. Re-syncs the plugin and hot-reloads the live Antigravity window over CDP with zero Electron restart.

You can toggle automatic updates or trigger manual **Check** / **Update** actions anytime under **Settings → Appearance → Config → Updates**.

### Cutting a Release

Release CI builds CSS, runs the full test suite, verifies the tag matches `package.json` (`version`), packages the runtime zip, generates `SHA256SUMS.txt`, and publishes the GitHub Release:

```bash
# Bump version in package.json and plugin.json first, then:
git tag vX.Y.Z && git push origin vX.Y.Z
```

---

## Русский

**Slate (`agy-slate`)** — облегчённый матовый UI, живой 512K-монитор контекста, плоский Swarm-виджет, автообновления без перезапуска и мультиязычный интерфейс (`English`, `Русский`, `简体中文` — автоопределение по локали ОС/хоста или переключение в настройках) для **Google Antigravity** (`2.39–2.40+`, требуется Node.js `>= 22`).

### Быстрая установка

```bash
git clone https://github.com/gulush1/agy-slate.git
cd agy-slate
npm run install:plugin
```

- Скрипт `install:plugin` сам добавляет `--remote-debugging-port=0` к ярлыкам Antigravity и запускает фоновый демон.
- **Опциональная интеграция Memory:** вкладка и модальное окно **Memory** появляются автоматически только при наличии отдельного локального плагина `memory` (`~/.gemini/config/plugins/memory`) и полностью скрыты, если он не установлен.
- Автообновления с проверкой `SHA256SUMS.txt` и мгновенным hot-reload включаются, отключаются и запускаются вручную в **Настройки → Внешний вид → Конфиг → Обновления**.
- Удаление и возврат исходного интерфейса: `npm run remove` (с `--purge-data` для полной очистки настроек и телеметрии).

---

## License

Licensed under **[GPL-3.0-only](./LICENSE)**. Full legal notices and third-party attributions are preserved in [`NOTICE`](./NOTICE) and [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
