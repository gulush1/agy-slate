import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const PLUGIN_NAME = 'agy-slate';
const PATCHED_SHORTCUTS_FILE = 'patched-shortcuts-v2.json';
const CDP_FLAG = '--remote-debugging-port=0';
const CDP_ANY_RE = /(?:^|\s)--remote-debugging-port(?:=|\s|$)/i;
const CDP_ZERO_TEST_RE = /(?:^|\s)--remote-debugging-port=0(?=\s|$)/i;
const CDP_ZERO_REPLACE_RE = /(?:^|\s)--remote-debugging-port=0(?=\s|$)/gi;

const WIN_SHORTCUT_LIST_PS = [
  '$ErrorActionPreference = "SilentlyContinue"',
  '$ProgressPreference = "SilentlyContinue"',
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  '$dirs = @()',
  'if ($env:SLATE_V2_LNK_DIRS) {',
  '  try { $rawDirs = ConvertFrom-Json -InputObject $env:SLATE_V2_LNK_DIRS; $dirs = if ($rawDirs -is [System.Array]) { $rawDirs } elseif ($null -ne $rawDirs) { @($rawDirs) } else { @() } } catch {}',
  '} else {',
  '  $dirs += [Environment]::GetFolderPath("Desktop")',
  '  if ($env:USERPROFILE) { $dirs += (Join-Path $env:USERPROFILE "Desktop") }',
  '  $dirs += [Environment]::GetFolderPath("Programs")',
  '  if ($env:APPDATA) { $dirs += (Join-Path $env:APPDATA "Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar") }',
  '  $dirs += [Environment]::GetFolderPath("CommonDesktopDirectory")',
  '  $dirs += [Environment]::GetFolderPath("CommonPrograms")',
  '}',
  '$extra = @()',
  'if ($env:SLATE_V2_LNK_EXTRA) {',
  '  try { $rawExtra = ConvertFrom-Json -InputObject $env:SLATE_V2_LNK_EXTRA; $extra = if ($rawExtra -is [System.Array]) { $rawExtra } elseif ($null -ne $rawExtra) { @($rawExtra) } else { @() } } catch {}',
  '}',
  '$seen = New-Object "System.Collections.Generic.HashSet[string]" ([System.StringComparer]::OrdinalIgnoreCase)',
  '$files = New-Object "System.Collections.Generic.List[string]"',
  'foreach ($f in $extra) {',
  '  if ($f -and (Test-Path -LiteralPath $f -PathType Leaf) -and $f.EndsWith(".lnk", [System.StringComparison]::OrdinalIgnoreCase)) {',
  '    $full = [System.IO.Path]::GetFullPath($f)',
  '    if ($seen.Add($full)) { [void]$files.Add($full) }',
  '  }',
  '}',
  'foreach ($d in $dirs) {',
  '  if (-not $d -or -not (Test-Path -LiteralPath $d -PathType Container)) { continue }',
  '  foreach ($item in @(Get-ChildItem -LiteralPath $d -Filter "*.lnk" -File -ErrorAction SilentlyContinue)) {',
  '    if ($seen.Add($item.FullName)) { [void]$files.Add($item.FullName) }',
  '  }',
  '  foreach ($sub in @(Get-ChildItem -LiteralPath $d -Directory -ErrorAction SilentlyContinue)) {',
  '    foreach ($item2 in @(Get-ChildItem -LiteralPath $sub.FullName -Filter "*.lnk" -File -ErrorAction SilentlyContinue)) {',
  '      if ($seen.Add($item2.FullName)) { [void]$files.Add($item2.FullName) }',
  '    }',
  '  }',
  '}',
  'if ($files.Count -eq 0) { Write-Output "[]"; exit 0 }',
  '$ws = New-Object -ComObject WScript.Shell',
  '$items = New-Object "System.Collections.Generic.List[object]"',
  'foreach ($lnk in $files) {',
  '  try {',
  '    $sc = $ws.CreateShortcut($lnk)',
  '    $tp = [string]$sc.TargetPath',
  '    if (-not $tp) { continue }',
  '    [void]$items.Add([pscustomobject]@{ lnkPath = $lnk; targetPath = $tp; arguments = [string]$sc.Arguments })',
  '  } catch {}',
  '}',
  'if ($items.Count -eq 0) { Write-Output "[]" } elseif ($items.Count -eq 1) { Write-Output ("[" + ($items[0] | ConvertTo-Json -Compress) + "]") } else { $items | ConvertTo-Json -Compress }',
].join('\n');

const WIN_SHORTCUT_APPLY_PS = [
  '$ErrorActionPreference = "Stop"',
  '$ProgressPreference = "SilentlyContinue"',
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  '$updates = @()',
  'if ($env:SLATE_V2_LNK_UPDATES) {',
  '  $rawUpd = ConvertFrom-Json -InputObject $env:SLATE_V2_LNK_UPDATES',
  '  $updates = if ($rawUpd -is [System.Array]) { $rawUpd } elseif ($null -ne $rawUpd) { @($rawUpd) } else { @() }',
  '}',
  '$ws = New-Object -ComObject WScript.Shell',
  '$applied = New-Object "System.Collections.Generic.List[string]"',
  '$skipped = New-Object "System.Collections.Generic.List[string]"',
  'foreach ($u in $updates) {',
  '  $p = [string]$u.lnkPath',
  '  if (-not $p) { continue }',
  '  try {',
  '    $sc = $ws.CreateShortcut($p)',
  '    $sc.Arguments = [string]$u.arguments',
  '    $sc.Save()',
  '    [void]$applied.Add($p)',
  '  } catch {',
  '    [void]$skipped.Add($p)',
  '  }',
  '}',
  '([pscustomobject]@{ applied = $applied.ToArray(); skipped = $skipped.ToArray() }) | ConvertTo-Json -Compress',
].join('\n');

const WIN_SHORTCUT_LIST_B64 = Buffer.from(WIN_SHORTCUT_LIST_PS, 'utf16le').toString('base64');
const WIN_SHORTCUT_APPLY_B64 = Buffer.from(WIN_SHORTCUT_APPLY_PS, 'utf16le').toString('base64');

export function getDefaultTargetDir() {
  return path.join(os.homedir(), '.gemini', 'config', 'plugins', PLUGIN_NAME);
}

export function getSlateDataDir() {
  const override = process.env.SLATE_V2_DATA_DIR?.trim();
  if (override) {
    return path.resolve(override);
  }
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), PLUGIN_NAME);
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Caches', PLUGIN_NAME);
  }
  return path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), PLUGIN_NAME);
}

export function isAntigravityExe(targetPath) {
  return path.win32.basename(String(targetPath ?? '')).toLowerCase() === 'antigravity.exe';
}

export function appendCdpFlag(rawArgs) {
  const trimmed = String(rawArgs ?? '').trim();
  if (CDP_ANY_RE.test(trimmed)) {
    return { changed: false, arguments: trimmed };
  }
  return { changed: true, arguments: trimmed ? `${trimmed} ${CDP_FLAG}` : CDP_FLAG };
}

export function removeCdpFlag(rawArgs) {
  const trimmed = String(rawArgs ?? '').trim();
  if (!CDP_ZERO_TEST_RE.test(trimmed)) {
    return { changed: false, arguments: trimmed };
  }
  const next = trimmed.replace(CDP_ZERO_REPLACE_RE, ' ').replace(/\s+/g, ' ').trim();
  return { changed: next !== trimmed, arguments: next };
}

const RETRYABLE_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        fs.renameSync(tmpPath, filePath);
        return;
      } catch (err) {
        const code = err && typeof err === 'object' ? err.code : undefined;
        if (!RETRYABLE_FS_CODES.has(code) || attempt === 4) {
          throw err;
        }
        sleepSync(25 * (attempt + 1));
      }
    }
  } finally {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch {
        void 0;
      }
    }
  }
}

function readPatchedShortcuts(targetDir) {
  const filePath = path.join(targetDir, PATCHED_SHORTCUTS_FILE);
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!Array.isArray(parsed?.patchedPaths)) return [];
    return parsed.patchedPaths.filter((p) => typeof p === 'string' && p.length > 0);
  } catch {
    return [];
  }
}

function savePatchedShortcuts(targetDir, pathsList) {
  const filePath = path.join(targetDir, PATCHED_SHORTCUTS_FILE);
  const unique = Array.from(new Set(pathsList.filter((p) => typeof p === 'string' && p.length > 0)));
  if (unique.length === 0) {
    if (fs.existsSync(filePath)) fs.rmSync(filePath, { force: true });
    return;
  }
  writeJsonAtomic(filePath, { patchedPaths: unique, updatedAt: new Date().toISOString() });
}

function runPowerShellEncoded(b64, extraEnv = {}) {
  const output = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', b64],
    {
      encoding: 'utf8',
      env: { ...process.env, ...extraEnv },
      windowsHide: true,
      timeout: 30000,
    },
  );
  const trimmed = output.trim();
  return trimmed ? JSON.parse(trimmed) : null;
}

function copyFileAtomic(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const tmpPath = `${dst}.tmp.${process.pid}`;
  try {
    fs.copyFileSync(src, tmpPath);
    fs.renameSync(tmpPath, dst);
  } catch {
    fs.copyFileSync(src, dst);
  } finally {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch {
        void 0;
      }
    }
  }
}

function migrateLegacySlateV2Data(targetDir) {
  const legacyDir = path.join(path.dirname(targetDir), 'slate-v2');
  if (!fs.existsSync(legacyDir)) return;

  const migrations = [
    'config.json',
  ];
  for (const rel of migrations) {
    const legacyFile = path.join(legacyDir, rel);
    const targetFile = path.join(targetDir, rel);
    if (fs.existsSync(targetFile) || !fs.existsSync(legacyFile)) continue;
    try {
      copyFileAtomic(legacyFile, targetFile);
      console.log(`[install] Migrated ${rel.replaceAll('\\', '/')} from legacy slate-v2.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[install] Skipped migrating ${rel.replaceAll('\\', '/')}: ${msg}`);
    }
  }
}

function lstatOrNull(targetPath) {
  try {
    return fs.lstatSync(targetPath);
  } catch (err) {
    if (err && typeof err === 'object' && err.code === 'ENOENT') return null;
    throw err;
  }
}

function assertNoSymlinkDir(dirPath) {
  const st = lstatOrNull(dirPath);
  if (st && (st.isSymbolicLink() || !st.isDirectory())) {
    throw new Error(`Refusing symlink or non-directory telemetry target: ${dirPath}`);
  }
}

function canonicalForCompare(targetPath) {
  const abs = path.resolve(targetPath);
  let resolved = abs;
  try {
    resolved = fs.realpathSync(abs);
  } catch {
    try {
      resolved = path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs));
    } catch {
      resolved = abs;
    }
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSameOrNestedPath(parentPath, candidatePath) {
  const rel = path.relative(canonicalForCompare(parentPath), canonicalForCompare(candidatePath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function copyMissingFiles(srcDir, dstDir) {
  assertNoSymlinkDir(dstDir);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    if (!isDir && !isFile) {
      const st = lstatOrNull(srcPath);
      if (!st || st.isSymbolicLink()) continue;
      isDir = st.isDirectory();
      isFile = st.isFile();
    }
    if (isDir) {
      copyMissingFiles(srcPath, dstPath);
    } else if (isFile && lstatOrNull(dstPath) === null) {
      copyFileAtomic(srcPath, dstPath);
    }
  }
}

function moveTelemetryOutOfPluginDir(targetDir) {
  const oldTelemetry = path.join(targetDir, 'telemetry');
  const newTelemetry = path.join(getSlateDataDir(), 'telemetry');
  try {
    const oldStat = lstatOrNull(oldTelemetry);
    if (oldStat && !oldStat.isSymbolicLink() && oldStat.isDirectory()) {
      assertNoSymlinkDir(getSlateDataDir());
      assertNoSymlinkDir(newTelemetry);
      if (!isSameOrNestedPath(oldTelemetry, newTelemetry)) {
        copyMissingFiles(oldTelemetry, newTelemetry);
        fs.rmSync(oldTelemetry, { recursive: true, force: true, maxRetries: 5 });
        console.log(`[install] Moved telemetry out of plugin dir to ${newTelemetry}.`);
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[install] Skipped moving telemetry out of plugin dir: ${msg}`);
  }
  try {
    fs.rmSync(path.join(targetDir, '.agy-slate.pid'), { force: true });
  } catch {
    void 0;
  }
}

function collectInstallFiles(rootDir) {
  const required = [
    path.join('dist', 'runtime.js'),
    path.join('dist', 'agy-slate-daemon.mjs'),
  ];
  const missing = required.filter((rel) => !fs.existsSync(path.join(rootDir, rel)));
  if (missing.length > 0) {
    throw new Error(`Missing build artifacts (${missing.join(', ')}). Run "npm run build" first.`);
  }

  const files = [
    'package.json',
    'plugin.json',
    path.join('assets', 'logo.svg'),
    path.join('sidecars', 'daemon', 'sidecar.json'),
    ...required,
    path.join('tools', 'install-plugin.mjs'),
  ];
  if (fs.existsSync(path.join(rootDir, 'dist', 'build-meta.json'))) {
    files.push(path.join('dist', 'build-meta.json'));
  }

  const themesDir = path.join(rootDir, 'themes');
  if (fs.existsSync(themesDir)) {
    const entries = fs.readdirSync(themesDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.json')) {
        files.push(path.join('themes', entry.name));
      }
    }
  }

  return files;
}

export function installPlugin(rootDir = REPO_ROOT, targetDir = getDefaultTargetDir(), options = {}) {
  const dryRun = Boolean(options.dryRun);
  const files = collectInstallFiles(rootDir);
  if (!dryRun) {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  for (const rel of files) {
    const src = path.join(rootDir, rel);
    const dst = path.join(targetDir, rel);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing source file: ${rel}`);
    }
    if (dryRun) {
      console.log(`[dry-run] copy ${rel} -> ${dst}`);
      continue;
    }
    copyFileAtomic(src, dst);
  }
  if (!dryRun && path.resolve(targetDir) === path.resolve(getDefaultTargetDir())) {
    migrateLegacySlateV2Data(targetDir);
    moveTelemetryOutOfPluginDir(targetDir);
  }
  const verb = dryRun ? '[dry-run] Would install' : '[install] Installed';
  console.log(`${verb} ${files.length} files to ${targetDir}`);
  console.log('[install] Existing config.json and patched-shortcuts-v2.json preserved (if present).');
  console.log('[install] Next step: enable [Slate](customization://agy-slate) in Antigravity Customizations / Plugins.');
  return { targetDir, files, dryRun };
}

export function uninstallPlugin(targetDir = getDefaultTargetDir(), options = {}) {
  const dryRun = Boolean(options.dryRun);
  const keepShortcuts = Boolean(options.keepShortcuts);
  if (path.basename(path.resolve(targetDir)) !== PLUGIN_NAME) {
    throw new Error(`Refusing to uninstall unexpected target directory: ${targetDir}`);
  }
  if (!fs.existsSync(targetDir)) {
    console.log(`[uninstall] Not installed: ${targetDir}`);
    return { targetDir, removed: false, dryRun };
  }
  if (!keepShortcuts && !options.shortcutsRestored) {
    restoreShortcuts(targetDir, { dryRun });
  }
  if (dryRun) {
    console.log(`[dry-run] remove ${targetDir}`);
    return { targetDir, removed: false, dryRun };
  }
  fs.rmSync(targetDir, { recursive: true, force: true, maxRetries: 5 });
  console.log(`[uninstall] Removed ${targetDir}`);
  return { targetDir, removed: true, dryRun };
}

export function patchShortcuts(targetDir = getDefaultTargetDir(), options = {}) {
  const dryRun = Boolean(options.dryRun);
  if (process.platform !== 'win32') {
    console.log('[shortcuts] Skipping --patch-shortcuts (Windows only).');
    return { patched: [], skipped: [], dryRun };
  }
  const listed = runPowerShellEncoded(WIN_SHORTCUT_LIST_B64);
  const shortcuts = Array.isArray(listed) ? listed : [];
  const updates = [];
  for (const item of shortcuts) {
    if (!item || !isAntigravityExe(item.targetPath)) continue;
    const next = appendCdpFlag(item.arguments);
    if (next.changed) {
      updates.push({ lnkPath: String(item.lnkPath), arguments: next.arguments });
    }
  }
  if (updates.length === 0) {
    console.log('[shortcuts] No unpatched antigravity.exe shortcuts found.');
    return { patched: [], skipped: [], dryRun };
  }
  if (dryRun) {
    for (const u of updates) {
      console.log(`[dry-run] patch shortcut ${u.lnkPath} -> ${u.arguments}`);
    }
    return { patched: updates.map((u) => u.lnkPath), skipped: [], dryRun };
  }
  const res = runPowerShellEncoded(WIN_SHORTCUT_APPLY_B64, {
    SLATE_V2_LNK_UPDATES: JSON.stringify(updates),
  });
  const applied = Array.isArray(res?.applied) ? res.applied : [];
  const skipped = Array.isArray(res?.skipped) ? res.skipped : [];
  if (applied.length > 0) {
    savePatchedShortcuts(targetDir, [...readPatchedShortcuts(targetDir), ...applied]);
  }
  console.log(`[shortcuts] Patched ${applied.length} shortcut(s), skipped ${skipped.length}.`);
  return { patched: applied, skipped, dryRun };
}

export function restoreShortcuts(targetDir = getDefaultTargetDir(), options = {}) {
  const dryRun = Boolean(options.dryRun);
  if (process.platform !== 'win32') {
    console.log('[shortcuts] Skipping --restore-shortcuts (Windows only).');
    return { restored: [], skipped: [], dryRun };
  }
  const tracked = readPatchedShortcuts(targetDir);
  if (tracked.length === 0) {
    console.log('[shortcuts] No tracked shortcuts in patched-shortcuts-v2.json.');
    return { restored: [], skipped: [], dryRun };
  }
  const listed = runPowerShellEncoded(WIN_SHORTCUT_LIST_B64, {
    SLATE_V2_LNK_DIRS: JSON.stringify([]),
    SLATE_V2_LNK_EXTRA: JSON.stringify(tracked),
  });
  const shortcuts = Array.isArray(listed) ? listed : [];
  const trackedSet = new Set(tracked.map((p) => path.win32.resolve(p).toLowerCase()));
  const updates = [];
  for (const item of shortcuts) {
    if (!item || !isAntigravityExe(item.targetPath)) continue;
    const normPath = path.win32.resolve(String(item.lnkPath)).toLowerCase();
    if (!trackedSet.has(normPath)) continue;
    const next = removeCdpFlag(item.arguments);
    if (next.changed) {
      updates.push({ lnkPath: String(item.lnkPath), arguments: next.arguments });
    }
  }
  if (dryRun) {
    for (const u of updates) {
      console.log(`[dry-run] restore shortcut ${u.lnkPath} -> ${u.arguments}`);
    }
    return { restored: updates.map((u) => u.lnkPath), skipped: [], dryRun };
  }
  if (updates.length === 0) {
    savePatchedShortcuts(targetDir, []);
    console.log('[shortcuts] Tracked shortcuts already clean.');
    return { restored: [], skipped: [], dryRun };
  }
  const res = runPowerShellEncoded(WIN_SHORTCUT_APPLY_B64, {
    SLATE_V2_LNK_UPDATES: JSON.stringify(updates),
  });
  const applied = Array.isArray(res?.applied) ? res.applied : [];
  const skipped = Array.isArray(res?.skipped) ? res.skipped : [];
  const skippedSet = new Set(skipped.map((p) => path.win32.resolve(String(p)).toLowerCase()));
  const remaining = tracked.filter((p) => skippedSet.has(path.win32.resolve(p).toLowerCase()));
  savePatchedShortcuts(targetDir, remaining);
  console.log(`[shortcuts] Restored ${applied.length} shortcut(s), skipped ${skipped.length}.`);
  return { restored: applied, skipped, dryRun };
}

function printUsage() {
  console.log('Usage: node tools/install-plugin.mjs [--install] [--uninstall] [--target <dir>] [--patch-shortcuts] [--restore-shortcuts] [--keep-shortcuts] [--dry-run]');
}

export function parseCliArgs(argv) {
  const args = Array.isArray(argv) ? argv : [];
  let dryRun = false;
  let doInstall = false;
  let doUninstall = false;
  let doPatch = false;
  let doRestore = false;
  let keepShortcuts = false;
  let target = null;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--install') doInstall = true;
    else if (arg === '--uninstall') doUninstall = true;
    else if (arg === '--patch-shortcuts') doPatch = true;
    else if (arg === '--restore-shortcuts') doRestore = true;
    else if (arg === '--keep-shortcuts') keepShortcuts = true;
    else if (arg === '--target') {
      const next = args[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Missing directory path for --target.');
      }
      target = next;
      i += 1;
    } else if (arg.startsWith('--target=')) {
      const val = arg.slice('--target='.length);
      if (!val) {
        throw new Error('Missing directory path for --target.');
      }
      target = val;
    }
  }

  return { dryRun, doInstall, doUninstall, doPatch, doRestore, keepShortcuts, target };
}

function main(argv) {
  const { dryRun, doInstall, doUninstall, doPatch, doRestore, keepShortcuts, target } = parseCliArgs(argv);

  if (!doInstall && !doUninstall && !doPatch && !doRestore) {
    printUsage();
    process.exitCode = 1;
    return;
  }
  if (doInstall && doUninstall) {
    throw new Error('Cannot combine --install and --uninstall.');
  }
  if (doPatch && doRestore) {
    throw new Error('Cannot combine --patch-shortcuts and --restore-shortcuts.');
  }

  const targetDir = target ? path.resolve(target) : getDefaultTargetDir();
  if (doInstall) installPlugin(REPO_ROOT, targetDir, { dryRun });
  if (doPatch) patchShortcuts(targetDir, { dryRun });
  let shortcutsRestored = false;
  if (doRestore) {
    restoreShortcuts(targetDir, { dryRun });
    shortcutsRestored = true;
  }
  if (doUninstall) uninstallPlugin(targetDir, { dryRun, keepShortcuts, shortcutsRestored });
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
