# Slate (`agy-slate`)

专为 Google Antigravity（`2.39–2.40+`）打造的哑光暗黑主题、512K 实时上下文窗口监控与扁平化 Swarm 工作台扩展。

[![CI](https://github.com/gulush1/agy-slate/actions/workflows/ci.yml/badge.svg)](https://github.com/gulush1/agy-slate/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/gulush1/agy-slate)](https://github.com/gulush1/agy-slate/releases)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-2563eb.svg)](./LICENSE)
[![Antigravity 2.39–2.40+](https://img.shields.io/badge/Antigravity-2.39--2.40%2B-1F1F1F)](#快速安装)
[![Node >=22](https://img.shields.io/badge/Node-%3E%3D22-303030)](#快速安装)

[English](./README.md) · **简体中文**

> **独立声明：** `Slate (agy-slate)` 为独立维护的开源项目，与 Google LLC 无任何关联，亦未获得其官方背书。

---

## 界面预览

![Slate 总览工作台、512K 上下文窗口监控与扁平化 Swarm](docs/assets/slate-overview.png)

![Slate 设置面板与 SHA-256 自动更新](docs/assets/slate-settings.png)

![Daylight Crystal 浅色通透模式](docs/assets/slate-light.png)

---

## 核心特性

- **哑光暗黑主题与通透浅色配色（`Claude Matte`、`Obsidian`、`Warm`、`Crystal`、`Alabaster`）** — 统一的 `#1F1F1F` / `#303030` 哑光暗色表面与清晰明快的浅色模式，消除多余轮廓线，提供 `120ms` 同步悬停微交互与零阴影伪影的 GPU Alpha 遮罩扫光效果。
- **总览工作台、512K 上下文窗口监控与扁平化 Swarm** — 对齐的 Lucide 模块图标、垂直树状引导线，以及直连后台守护进程的数据桥接：实时展示 Token 占用分布（对话消息 / 工具输出 / 系统与规则 / 剩余可用空间），并在达到 `75%`（琥珀色）和 `88%`（红色）时触发动态告警（即使关闭侧边栏 iframe 也能保持实时更新）。
- **推理强度滑块、行内 Diff 与全能文件预览** — 模型菜单内置分模型**推理强度滑块**（自动记忆各模型偏好），支持对话内 Git Diff 行内预览、带语法高亮与图片轮播的 Markdown 富文本阅读器，以及右键快捷 `/compact`、`/learn`、`/btw` 侧边提问操作。
- **零重启热更新（GitHub Releases 自动更新）** — 内置后台守护进程定期检查 `gulush1/agy-slate` GitHub Releases，在应用前对发行包执行 `SHA256SUMS.txt` 校验和验证，完整保留用户配置，并通过 CDP 对运行中的 Antigravity 窗口执行零重启热更新（可在设置中随时开启/关闭或一键检查与安装）。
- **多语言界面（`English`、`Русский`、`简体中文`）** — 自动根据操作系统或宿主界面语言识别，也支持在 **Settings → Appearance（设置 → 外观）** 中随时手动切换。
- **性能优先架构** — `30Hz` 节律动画调度、严格控制 Ch1 首包体积预算、零 `:has()` 选择器、窗口失焦自动暂停动画，并内置卡顿黑匣子记录器（`npm run freezes`）。
- **可选记忆插件集成（`Memory` 侧边栏与弹窗）** — *非默认捆绑功能：仅当本地安装了独立的 Antigravity `memory` 插件（`~/.gemini/config/plugins/memory`）时自动激活，未安装时完全隐藏。*

---

## 快速安装

环境要求：**Node.js >= 22** 与 **Google Antigravity（`2.39–2.40+`）**。

```bash
git clone https://github.com/gulush1/agy-slate.git
cd agy-slate
npm run install:plugin
```

执行 `npm run install:plugin` 后，安装器会自动编译 CSS、将运行时同步至 `~/.gemini/config/plugins/obsidian-prism`、启动后台 sidecar 守护进程，并为 Antigravity 快捷方式自动附加 `--remote-debugging-port=0`，在不修改宿主程序文件的前提下完成 CDP 桥接注入。

- **检查运行状态：** `node tools/install-plugin.cjs --status`
- **自定义配置：** 在 Antigravity 内打开 **Settings → Appearance（设置 → 外观）**（支持 `English`、`Русский`、`简体中文` 界面语言自动识别或手动切换，并提供主题预设、功能模块与更新管理）。
- **卸载与还原：** 运行 `npm run remove` 即可停止守护进程并恢复原生 Antigravity 界面（附加 `npm run remove -- --purge-data` 可同时清除本地配置、缓存与遥测数据）。

---

## 常用命令

| 命令 | 用途说明 |
| :--- | :--- |
| `npm run install:plugin` | 编译 CSS、同步插件运行时、配置快捷方式 CDP 参数并启动守护进程 |
| `npm run remove` | 停止守护进程与监听器，并恢复原生 Antigravity DOM（加 `--purge-data` 清除本地状态） |
| `npm run build:css` | 校验并编译 `src/styles/*.css` 为紧凑型 LF 换行 `style.css` 与延迟加载 CSS 分包 |
| `npm test` | 运行基于 `node --test` 的单元测试、打包预算、CSS 完整性与冒烟测试套件 |
| `npm run freezes` | 查看卡顿黑匣子记录的掉帧、CLS 偏移与长动画帧（LoAF）日志 |
| `npm run inject` | 对当前已打开的 Antigravity 窗口执行单次 CDP 注入（开发/预览调试用） |
| `npm run watch` | 启动开发监听模式，支持 CSS / JS / 配置变更实时热重载 |
| `npm run daemon` | 在前台运行 sidecar 守护进程（`sidecars/daemon/main.mjs`） |
| `npm run clean:legacy` | 清理历史版本遗留的 `app.asar` 标记（不修改宿主核心逻辑） |

---

## 自动更新与版本发布

### 自动检查与零重启热更新

后台守护进程会在启动时及每隔 6 小时通过白名单 HTTPS 与重定向校验路径访问 [`gulush1/agy-slate` Releases](https://github.com/gulush1/agy-slate/releases)：

1. 依据 `SHA256SUMS.txt` 对发行归档包执行严格校验和验证（fail-closed），并在解压时拦截符号链接与路径穿越攻击。
2. 完整保留用户的 `config.json`、仓库元数据及遥测统计数据。
3. 重新同步插件文件并通过 CDP 对运行中的 Antigravity 窗口执行零重启热更新，无需重启 Electron。

你可以在 **Settings → Appearance → Config → Updates**（**设置 → 外观 → 配置 → 更新**）中随时开启/关闭自动更新，或手动点击 **Check（检查）** / **Update（更新）**。

### 发布新版本（CI）

推送 `v*` 标签后，Release CI 会自动编译 CSS、运行完整测试套件、校验标签与 `package.json` 中 `version` 字段一致、打包运行时归档、生成 `SHA256SUMS.txt` 并发布 GitHub Release：

```bash
# 先同步更新 package.json 与 plugin.json 中的版本号，再推送标签：
git tag vX.Y.Z && git push origin vX.Y.Z
```

---

## 可选记忆插件集成

**Memory 侧边栏与弹窗**属于可选扩展集成，并非强制捆绑组件：

- 当检测到 `~/.gemini/config/plugins/memory` 存在时自动启用，提供作用域浏览、`Summary` 与可编辑 `MEMORY.md` 对照视图、主题检索、跨记忆与历史对话搜索，以及 `memory_save` / `memory_forget` 步骤可视化卡片。
- 若未安装该插件，相关入口会自动隐藏，保持界面简洁无多余干扰。

---

## 开源协议

基于 **[GPL-3.0-only](./LICENSE)** 协议开源发布。完整的法律声明与第三方上游致谢详见 [`NOTICE`](./NOTICE) 与 [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)。
