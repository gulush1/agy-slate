import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SlateConfig } from '../shared/config';
import {
  BRIDGE_BINDING,
  BRIDGE_RESOLVE_FN,
  RUNTIME_GLOBAL,
  type BridgeRequest,
  type BridgeResponse,
  type FileReadPayload,
  type MemoryProxyPayload,
  type SwarmOverviewPayload,
  type UsageRollupPayload,
} from '../shared/protocol';
import { CdpSession, discoverCdpPort, isEligibleTarget, listTargets, serializeJsonForEval, type CdpTargetInfo } from './cdp';
import { createAutoUpdater } from './auto-updater';
import { createConfigStore } from './config-store';
import { readLocalFileSafe } from './file-reader';
import { createFreezeLogWriter } from './freeze-log';
import { createMemoryClient, redactSecrets } from './memory-client';
import { createSwarmReader } from './swarm-reader';
import { createUsageRollupReader } from './usage-rollup';

const POLL_INTERVAL_MS = 4000;
const FAST_POLL_INTERVAL_MS = 500;
const RELOAD_DEBOUNCE_MS = 180;
const MAX_BINDING_PAYLOAD_BYTES = 512 * 1024;
const ENTRY_DIR = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.basename(ENTRY_DIR) === 'daemon' ? path.resolve(ENTRY_DIR, '..', '..', 'dist') : ENTRY_DIR;
const PLUGIN_ROOT = path.resolve(DIST_DIR, '..');
const RUNTIME_PATH = path.join(DIST_DIR, 'runtime.js');
const META_PATH = path.join(DIST_DIR, 'build-meta.json');
const CONFIG_PATH = process.env.SLATE_V2_CONFIG_PATH || path.join(PLUGIN_ROOT, 'config.json');
function resolveSlateDataDir(): string {
  const override = process.env.SLATE_V2_DATA_DIR?.trim();
  if (override) return path.resolve(override);
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'agy-slate');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Caches', 'agy-slate');
  }
  return path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'agy-slate');
}
const DATA_DIR = resolveSlateDataDir();
const PID_PATH = path.join(DATA_DIR, '.agy-slate.pid');

interface RuntimeBundle { code: string; codeHash: string; version: string; }
interface AttachedTarget {
  targetId: string;
  session: CdpSession;
  scriptId: string | null;
  mainFrameId: string | null;
  mainExecutionContextId: number | null;
  defaultContexts: Map<string, number>;
  appliedConfigSeq: number;
  preloadQueue: Promise<void>;
  unsubs: Array<() => void>;
}

function readFallbackVersion(): string {
  return typeof __SLATE_V2_VERSION__ === 'string' ? __SLATE_V2_VERSION__ : '2.0.0';
}

function readBuildVersion(): string {
  try {
    const parsed = JSON.parse(fs.readFileSync(META_PATH, 'utf8')) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.trim() ? parsed.version : readFallbackVersion();
  } catch {
    return readFallbackVersion();
  }
}

function loadRuntimeBundle(): RuntimeBundle | null {
  try {
    const code = fs.readFileSync(RUNTIME_PATH, 'utf8');
    if (!code.trim()) return null;
    const codeHash = crypto.createHash('sha256').update(code).digest('hex').slice(0, 16);
    return { code, codeHash, version: readBuildVersion() };
  } catch {
    return null;
  }
}

const buildInjectionScript = (bundle: RuntimeBundle, config: SlateConfig): string =>
  `window.__SLATE_V2_INIT__ = ${serializeJsonForEval({ config, codeHash: bundle.codeHash })};\n${bundle.code}\n//# sourceURL=slate-v2-runtime.js`;
const buildApplyConfigExpr = (config: SlateConfig): string =>
  `window[${serializeJsonForEval(RUNTIME_GLOBAL)}]?.applyConfig?.(${serializeJsonForEval(config)})`;
const buildDestroyExpr = (): string => `window[${serializeJsonForEval(RUNTIME_GLOBAL)}]?.destroy?.()`;
const buildResolveExpr = (id: string, res: BridgeResponse): string =>
  `window[${serializeJsonForEval(BRIDGE_RESOLVE_FN)}]?.(${serializeJsonForEval(id)}, ${serializeJsonForEval(JSON.stringify(res))})`;

function replacePreloadScript(attached: AttachedTarget, source: string, shouldApply: () => boolean = () => true): Promise<void> {
  const run = async (): Promise<void> => {
    if (attached.session.isClosed() || !shouldApply()) return;
    if (attached.scriptId) {
      const oldId = attached.scriptId;
      attached.scriptId = null;
      await attached.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: oldId }).catch(() => void 0);
    }
    if (attached.session.isClosed() || !shouldApply()) return;
    const result = await attached.session.send<{ identifier?: unknown }>('Page.addScriptToEvaluateOnNewDocument', { source });
    attached.scriptId = typeof result?.identifier === 'string' ? result.identifier : null;
  };
  const next = attached.preloadQueue.then(run, run);
  attached.preloadQueue = next.catch(() => void 0);
  return next;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: unknown }).code === 'EPERM';
  }
}

function acquirePidLock(): boolean {
  fs.mkdirSync(path.dirname(PID_PATH), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(PID_PATH, 'wx');
      try {
        fs.writeFileSync(fd, `${process.pid}\n`, 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      return true;
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? (err as { code?: unknown }).code : null;
      if (code !== 'EEXIST') throw err;
      let existing = Number.NaN;
      try {
        existing = Number.parseInt(fs.readFileSync(PID_PATH, 'utf8').trim(), 10);
      } catch {
        existing = Number.NaN;
      }
      if (Number.isInteger(existing) && existing > 0 && existing !== process.pid && isProcessAlive(existing)) {
        console.log(`[slate-v2] daemon already running (pid ${existing})`);
        return false;
      }
      if (attempt === 0) {
        try { fs.unlinkSync(PID_PATH); } catch { void 0; }
        continue;
      }
      return false;
    }
  }
  return false;
}

function releasePidLock(): void {
  try {
    if (Number.parseInt(fs.readFileSync(PID_PATH, 'utf8').trim(), 10) === process.pid) fs.unlinkSync(PID_PATH);
  } catch {
    void 0;
  }
}

function watchDirFile(dir: string, fileNames: ReadonlySet<string>, onChange: () => void): fs.FSWatcher | null {
  try {
    fs.mkdirSync(dir, { recursive: true });
    return fs.watch(dir, (_event, filename) => {
      if (typeof filename !== 'string' || fileNames.has(filename)) onChange();
    });
  } catch {
    return null;
  }
}

function parseBridgeRequest(raw: unknown): BridgeRequest | null {
  if (typeof raw !== 'string') return null;
  if (raw.length > MAX_BINDING_PAYLOAD_BYTES || Buffer.byteLength(raw, 'utf8') > MAX_BINDING_PAYLOAD_BYTES) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<BridgeRequest>;
    return typeof parsed.id === 'string' && parsed.id && typeof parsed.method === 'string' ? (parsed as BridgeRequest) : null;
  } catch {
    return null;
  }
}

async function runRemove(): Promise<void> {
  const port = discoverCdpPort();
  if (!port) { console.log('[slate-v2] CDP port unavailable; nothing to remove'); return; }
  let targets: CdpTargetInfo[] = [];
  try {
    targets = (await listTargets(port)).filter(isEligibleTarget);
  } catch {
    console.log('[slate-v2] unable to list CDP targets; nothing to remove');
    return;
  }
  const destroyExpr = buildDestroyExpr();
  for (const target of targets) {
    const session = new CdpSession();
    try {
      await session.connect(target.webSocketDebuggerUrl);
      await session.send('Runtime.evaluate', { expression: destroyExpr, awaitPromise: false });
      await session.send('Runtime.removeBinding', { name: BRIDGE_BINDING }).catch(() => void 0);
    } catch {
      void 0;
    } finally {
      session.close();
    }
  }
  console.log(`[slate-v2] removed from ${targets.length} target(s)`);
}

async function runOnce(): Promise<void> {
  const bundle = loadRuntimeBundle();
  if (!bundle) { console.error(`[slate-v2] runtime bundle missing at ${RUNTIME_PATH}`); process.exitCode = 1; return; }
  const port = discoverCdpPort();
  if (!port) { console.error('[slate-v2] CDP port not found'); process.exitCode = 1; return; }
  const injectionScript = buildInjectionScript(bundle, createConfigStore(CONFIG_PATH).read());
  const targets = (await listTargets(port)).filter(isEligibleTarget);
  let injected = 0;
  for (const target of targets) {
    const session = new CdpSession();
    try {
      await session.connect(target.webSocketDebuggerUrl);
      await session.send('Runtime.enable');
      await session.send('Page.enable');
      await session.send('Runtime.addBinding', { name: BRIDGE_BINDING });
      await session.send('Page.addScriptToEvaluateOnNewDocument', { source: injectionScript });
      await session.send('Runtime.evaluate', { expression: injectionScript, awaitPromise: false });
      injected += 1;
    } catch (err) {
      console.error(`[slate-v2] inject failed for ${target.id}: ${redactSecrets(err instanceof Error ? err.message : String(err))}`);
    } finally {
      session.close();
    }
  }
  console.log(`[slate-v2] injected ${injected}/${targets.length} target(s) (${bundle.codeHash})`);
}

async function runWatch(): Promise<void> {
  if (!acquirePidLock()) return;
  const configStore = createConfigStore(CONFIG_PATH);
  const memoryClient = createMemoryClient();
  const swarmReader = createSwarmReader();
  const usageRollup = createUsageRollupReader(undefined, { cachePath: path.join(DATA_DIR, 'telemetry', 'usage-cache.json') });
  const freezeLog = createFreezeLogWriter(DATA_DIR);
  const autoUpdater = createAutoUpdater({
    rootDir: PLUGIN_ROOT,
    statePath: path.join(DATA_DIR, 'telemetry', 'updater-state.json'),
    getAutoUpdateEnabled: () => configStore.read().autoUpdate,
    log: (m) => console.log(m),
  });
  const attached = new Map<string, AttachedTarget>();
  let currentBundle = loadRuntimeBundle();
  let shuttingDown = false;
  let syncInFlight = false;
  let configSeq = 0;
  let configTimer: ReturnType<typeof setTimeout> | null = null;
  let runtimeTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;

  const clearPollTimer = (): void => {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  };

  const schedulePoll = (): void => {
    clearPollTimer();
    if (shuttingDown) return;
    pollTimer = setTimeout(() => {
      pollTimer = null;
      void syncTargets();
    }, attached.size === 0 ? FAST_POLL_INTERVAL_MS : POLL_INTERVAL_MS);
  };

  const detachTarget = (targetId: string): void => {
    const entry = attached.get(targetId);
    if (!entry) return;
    attached.delete(targetId);
    entry.defaultContexts.clear();
    entry.mainExecutionContextId = null;
    for (const unsub of entry.unsubs) unsub();
    entry.session.close();
    if (attached.size === 0 && !shuttingDown && !syncInFlight) schedulePoll();
  };

  const broadcastConfig = async (config: SlateConfig, excludeTargetId?: string): Promise<void> => {
    const seq = ++configSeq;
    const expr = buildApplyConfigExpr(config);
    const preload = currentBundle ? buildInjectionScript(currentBundle, config) : null;
    const tasks = Array.from(attached.entries()).map(async ([id, entry]) => {
      if (entry.session.isClosed()) { detachTarget(id); return; }
      if (seq < entry.appliedConfigSeq) return;
      entry.appliedConfigSeq = seq;
      if (preload) {
        await replacePreloadScript(entry, preload, () => seq === entry.appliedConfigSeq).catch(() => void 0);
      }
      if (id !== excludeTargetId && seq === entry.appliedConfigSeq && !entry.session.isClosed()) {
        await entry.session.send('Runtime.evaluate', { expression: expr, awaitPromise: false }).catch(() => void 0);
      }
    });
    await Promise.allSettled(tasks);
  };

  const handleBinding = async (source: AttachedTarget, params: Record<string, unknown>): Promise<void> => {
    if (params.name !== BRIDGE_BINDING) return;
    if (source.mainExecutionContextId === null || params.executionContextId !== source.mainExecutionContextId) return;
    const reqContextId = source.mainExecutionContextId;
    const req = parseBridgeRequest(params.payload);
    if (!req) return;
    if (req.method === 'telemetry:freeze') {
      void freezeLog.enqueue(req.payload, { targetId: source.targetId });
      return;
    }
    let response: BridgeResponse;
    try {
      if (req.method === 'config:get') {
        response = { id: req.id, ok: true, status: 200, data: configStore.read() };
      } else if (req.method === 'config:set') {
        const updated = configStore.patch(req.payload);
        void broadcastConfig(updated, source.targetId);
        response = { id: req.id, ok: true, status: 200, data: updated };
      } else if (req.method === 'memory:request') {
        const res = await memoryClient.request(req.payload as MemoryProxyPayload);
        response = { id: req.id, ok: res.ok, status: res.status, data: res.data, error: res.error };
      } else if (req.method === 'overview:swarm') {
        const data = swarmReader.read((req.payload ?? { conversationId: '' }) as SwarmOverviewPayload);
        response = { id: req.id, ok: true, status: 200, data };
      } else if (req.method === 'usage:rollup') {
        const data = await usageRollup.read(req.payload as UsageRollupPayload | undefined);
        response = { id: req.id, ok: true, status: 200, data };
      } else if (req.method === 'file:read') {
        const res = readLocalFileSafe(req.payload as FileReadPayload);
        response = res.ok
          ? { id: req.id, ok: true, status: 200, data: res.data }
          : { id: req.id, ok: false, status: res.status, error: redactSecrets(res.error) };
      } else if (req.method === 'daemon:ping') {
        response = { id: req.id, ok: true, status: 200, data: { version: currentBundle?.version ?? readBuildVersion(), codeHash: currentBundle?.codeHash ?? '', pid: process.pid, targets: attached.size } };
      } else if (req.method === 'updater:status') {
        response = { id: req.id, ok: true, status: 200, data: autoUpdater.getStatus() };
      } else if (req.method === 'updater:check') {
        const res = await autoUpdater.checkNow({ force: Boolean((req.payload as { force?: unknown } | undefined)?.force) });
        response = { id: req.id, ok: res.ok, status: res.ok ? 200 : 502, data: autoUpdater.getStatus(), error: res.error ?? undefined };
      } else if (req.method === 'updater:apply') {
        const res = await autoUpdater.applyNow();
        response = { id: req.id, ok: res.ok, status: res.ok ? 200 : 500, data: res, error: res.error ?? undefined };
      } else {
        response = { id: req.id, ok: false, status: 400, error: 'Unknown bridge method' };
      }
    } catch (err) {
      response = { id: req.id, ok: false, status: 500, error: redactSecrets(err instanceof Error ? err.message : String(err)) };
    }
    if (!source.session.isClosed() && source.mainExecutionContextId === reqContextId) {
      await source.session.send('Runtime.evaluate', { expression: buildResolveExpr(req.id, response), contextId: reqContextId, awaitPromise: false }).catch(() => void 0);
    }
  };

  const attachTarget = async (target: CdpTargetInfo, bundle: RuntimeBundle): Promise<void> => {
    const existing = attached.get(target.id);
    if (existing && !existing.session.isClosed()) return;
    if (existing) detachTarget(target.id);
    const session = new CdpSession();
    const entry: AttachedTarget = {
      targetId: target.id,
      session,
      scriptId: null,
      mainFrameId: null,
      mainExecutionContextId: null,
      defaultContexts: new Map<string, number>(),
      appliedConfigSeq: 0,
      preloadQueue: Promise.resolve(),
      unsubs: [],
    };
    entry.unsubs.push(
      session.onEvent('Runtime.bindingCalled', (params) => void handleBinding(entry, params)),
      session.onEvent('Runtime.executionContextCreated', (params) => {
        const ctx = params.context as { id?: unknown; auxData?: { isDefault?: unknown; frameId?: unknown } } | undefined;
        const ctxId = ctx?.id;
        const aux = ctx?.auxData;
        if (typeof ctxId === 'number' && aux?.isDefault === true && typeof aux.frameId === 'string') {
          entry.defaultContexts.set(aux.frameId, ctxId);
          if (aux.frameId === entry.mainFrameId) entry.mainExecutionContextId = ctxId;
        }
      }),
      session.onEvent('Runtime.executionContextDestroyed', (params) => {
        const ctxId = params.executionContextId;
        if (typeof ctxId !== 'number') return;
        for (const [frameId, id] of entry.defaultContexts) {
          if (id === ctxId) entry.defaultContexts.delete(frameId);
        }
        if (entry.mainExecutionContextId === ctxId) entry.mainExecutionContextId = null;
      }),
      session.onEvent('Runtime.executionContextsCleared', () => {
        entry.defaultContexts.clear();
        entry.mainExecutionContextId = null;
      }),
      session.onEvent('Page.frameNavigated', (params) => {
        const frame = params.frame as { id?: unknown; parentId?: unknown; url?: unknown } | undefined;
        if (typeof frame?.id === 'string' && !frame.parentId) {
          if (typeof frame.url === 'string' && /^(?:file|blob|data|about|devtools|chrome|chrome-extension|edge|plugin):/i.test(frame.url.trim())) {
            detachTarget(target.id);
            return;
          }
          entry.mainFrameId = frame.id;
          entry.mainExecutionContextId = entry.defaultContexts.get(frame.id) ?? null;
        }
      }),
      session.onClose(() => detachTarget(target.id)),
    );
    const disposeEntry = (): void => {
      if (attached.has(target.id)) { detachTarget(target.id); return; }
      entry.defaultContexts.clear();
      entry.mainExecutionContextId = null;
      for (const unsub of entry.unsubs) unsub();
      session.close();
    };
    try {
      await session.connect(target.webSocketDebuggerUrl);
      if (shuttingDown) { disposeEntry(); return; }
      await session.send('Page.enable');
      const frameTree = await session.send<{ frameTree?: { frame?: { id?: unknown } } }>('Page.getFrameTree');
      const mainFrameId = frameTree?.frameTree?.frame?.id;
      entry.mainFrameId = typeof mainFrameId === 'string' ? mainFrameId : null;
      if (entry.mainFrameId && entry.mainExecutionContextId === null) {
        entry.mainExecutionContextId = entry.defaultContexts.get(entry.mainFrameId) ?? null;
      }
      await session.send('Runtime.enable');
      await session.send('Runtime.addBinding', { name: BRIDGE_BINDING });
      if (shuttingDown || session.isClosed()) { disposeEntry(); return; }
      const initSeq = configSeq;
      const injectionScript = buildInjectionScript(bundle, configStore.read());
      entry.appliedConfigSeq = initSeq;
      attached.set(target.id, entry);
      await replacePreloadScript(entry, injectionScript, () => initSeq === entry.appliedConfigSeq);
      if (!session.isClosed()) {
        await session.send('Runtime.evaluate', { expression: injectionScript, awaitPromise: false });
        if (initSeq !== entry.appliedConfigSeq && !session.isClosed()) {
          await session.send('Runtime.evaluate', { expression: buildApplyConfigExpr(configStore.read()), awaitPromise: false }).catch(() => void 0);
        }
      }
    } catch {
      disposeEntry();
    }
  };

  const syncTargets = async (): Promise<void> => {
    if (shuttingDown || syncInFlight) return;
    syncInFlight = true;
    try {
      const bundle = currentBundle ?? loadRuntimeBundle();
      if (!bundle) return;
      currentBundle = bundle;
      const port = discoverCdpPort();
      if (!port) return;
      const eligible = (await listTargets(port)).filter(isEligibleTarget);
      const liveIds = new Set(eligible.map((t) => t.id));
      for (const id of Array.from(attached.keys())) if (!liveIds.has(id)) detachTarget(id);
      for (const target of eligible) await attachTarget(target, bundle);
    } catch {
      void 0;
    } finally {
      syncInFlight = false;
      schedulePoll();
    }
  };

  const reloadRuntime = async (): Promise<void> => {
    if (shuttingDown) return;
    const next = loadRuntimeBundle();
    if (!next) return;
    if (currentBundle && next.codeHash === currentBundle.codeHash) {
      currentBundle = { ...currentBundle, version: next.version };
      return;
    }
    currentBundle = next;
    const injectionScript = buildInjectionScript(next, configStore.read());
    for (const [id, entry] of Array.from(attached.entries())) {
      if (entry.session.isClosed()) { detachTarget(id); continue; }
      await replacePreloadScript(entry, injectionScript).catch(() => void 0);
      await entry.session.send('Runtime.evaluate', { expression: injectionScript, awaitPromise: false }).catch(() => void 0);
    }
  };

  const daemonFile = path.join(DIST_DIR, 'agy-slate-daemon.mjs');
  const readDaemonHash = (): string => {
    try { return crypto.createHash('sha256').update(fs.readFileSync(daemonFile)).digest('hex'); }
    catch { return ''; }
  };
  const initialDaemonHash = readDaemonHash();
  const configWatcher = watchDirFile(path.dirname(CONFIG_PATH), new Set([path.basename(CONFIG_PATH)]), () => {
    if (configTimer) clearTimeout(configTimer);
    configTimer = setTimeout(() => { configTimer = null; if (!configStore.isRecentSelfWrite()) void broadcastConfig(configStore.read()); }, RELOAD_DEBOUNCE_MS);
  });
  const distWatcher = watchDirFile(DIST_DIR, new Set(['runtime.js', 'build-meta.json', 'agy-slate-daemon.mjs']), () => {
    if (runtimeTimer) clearTimeout(runtimeTimer);
    runtimeTimer = setTimeout(() => {
      runtimeTimer = null;
      const nextDaemonHash = readDaemonHash();
      if (initialDaemonHash && nextDaemonHash && nextDaemonHash !== initialDaemonHash) {
        shutdown();
        process.exit(0);
      }
      void reloadRuntime();
    }, RELOAD_DEBOUNCE_MS);
  });
  const warmupTimer = setTimeout(() => {
    if (!shuttingDown) void usageRollup.warmup({ rangeDays: 0 }).catch(() => void 0);
  }, 200);
  const shutdown = (): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    autoUpdater.stop();
    clearPollTimer();
    clearTimeout(warmupTimer);
    if (configTimer) clearTimeout(configTimer);
    if (runtimeTimer) clearTimeout(runtimeTimer);
    configWatcher?.close();
    distWatcher?.close();
    for (const id of Array.from(attached.keys())) detachTarget(id);
    releasePidLock();
  };
  process.once('SIGINT', () => { shutdown(); process.exit(0); });
  process.once('SIGTERM', () => { shutdown(); process.exit(0); });
  process.once('exit', () => releasePidLock());
  await syncTargets();
  autoUpdater.start();
  console.log(`[slate-v2] daemon watching (pid ${process.pid})`);
}

const args = new Set(process.argv.slice(2));
(args.has('--remove') ? runRemove() : args.has('--once') ? runOnce() : runWatch()).catch((err: unknown) => {
  console.error(`[slate-v2] fatal: ${redactSecrets(err instanceof Error ? err.message : String(err))}`);
  releasePidLock();
  process.exitCode = 1;
});
