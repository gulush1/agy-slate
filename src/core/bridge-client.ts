import type { SlateConfig } from '../shared/config';
import {
  BRIDGE_BINDING,
  BRIDGE_RESOLVE_FN,
  type BridgeMethod,
  type BridgeRequest,
  type BridgeResponse,
  type FileReadPayload,
  type FileReadResult,
  type FreezeReportPayload,
  type HomeUsageRollup,
  type MemoryProxyPayload,
  type SwarmOverviewPayload,
  type SwarmOverviewResponse,
  type UpdaterApplyResult,
  type UpdaterStatusSnapshot,
  type UsageRollupPayload,
} from '../shared/protocol';

export interface BridgeClient {
  call<T = unknown>(method: BridgeMethod, payload?: unknown, timeoutMs?: number): Promise<BridgeResponse<T>>;
  getConfig(): Promise<BridgeResponse<SlateConfig>>;
  setConfig(patch: Partial<SlateConfig>): Promise<BridgeResponse<SlateConfig>>;
  memoryRequest<T = unknown>(req: MemoryProxyPayload): Promise<BridgeResponse<T>>;
  readSwarmOverview(payload: SwarmOverviewPayload): Promise<BridgeResponse<SwarmOverviewResponse>>;
  readUsageRollup(payload?: UsageRollupPayload): Promise<BridgeResponse<HomeUsageRollup>>;
  readLocalFile(payload: FileReadPayload): Promise<BridgeResponse<FileReadResult>>;
  getUpdaterStatus(): Promise<BridgeResponse<UpdaterStatusSnapshot>>;
  checkUpdater(force?: boolean): Promise<BridgeResponse<UpdaterStatusSnapshot>>;
  applyUpdate(): Promise<BridgeResponse<UpdaterApplyResult>>;
  reportFreeze(payload: FreezeReportPayload): void;
  destroy(): void;
}

interface PendingEntry {
  timer: ReturnType<typeof setTimeout>;
  resolve: (res: BridgeResponse<unknown>) => void;
}

const DEFAULT_TIMEOUT_MS = 12000;

export function createBridgeClient(): BridgeClient {
  const win = window as unknown as Record<string, unknown>;
  const pending = new Map<string, PendingEntry>();
  let seq = 0;
  let destroyed = false;

  const resolver = (id: string, rawJson: string): void => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    try {
      const parsed = JSON.parse(rawJson) as Partial<BridgeResponse<unknown>>;
      entry.resolve({
        id,
        ok: Boolean(parsed.ok),
        data: parsed.data,
        error: typeof parsed.error === 'string' ? parsed.error : undefined,
        status: typeof parsed.status === 'number' ? parsed.status : undefined,
      });
    } catch {
      entry.resolve({ id, ok: false, error: 'Invalid bridge response', status: 500 });
    }
  };

  win[BRIDGE_RESOLVE_FN] = resolver;

  const call = <T = unknown>(
    method: BridgeMethod,
    payload?: unknown,
    timeoutMs: number = DEFAULT_TIMEOUT_MS,
  ): Promise<BridgeResponse<T>> => {
    seq += 1;
    const id = `sv2_${seq}_${Date.now().toString(36)}`;
    if (destroyed) {
      return Promise.resolve({ id, ok: false, error: 'Bridge destroyed', status: 499 });
    }
    const binding = win[BRIDGE_BINDING];
    if (typeof binding !== 'function') {
      return Promise.resolve({ id, ok: false, error: 'Bridge unavailable', status: 503 });
    }
    return new Promise<BridgeResponse<T>>((resolve) => {
      const timer = setTimeout(() => {
        if (!pending.delete(id)) return;
        resolve({ id, ok: false, error: 'Bridge timeout', status: 504 });
      }, timeoutMs);
      pending.set(id, {
        timer,
        resolve: resolve as (res: BridgeResponse<unknown>) => void,
      });
      const req: BridgeRequest = payload === undefined ? { id, method } : { id, method, payload };
      try {
        (binding as (raw: string) => void)(JSON.stringify(req));
      } catch (err) {
        if (!pending.delete(id)) return;
        clearTimeout(timer);
        resolve({
          id,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
          status: 500,
        });
      }
    });
  };

  const getConfig = (): Promise<BridgeResponse<SlateConfig>> => call<SlateConfig>('config:get');

  const setConfig = (patch: Partial<SlateConfig>): Promise<BridgeResponse<SlateConfig>> =>
    call<SlateConfig>('config:set', patch);

  const memoryRequest = <T = unknown>(req: MemoryProxyPayload): Promise<BridgeResponse<T>> =>
    call<T>('memory:request', req, req.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  const readSwarmOverview = (
    payload: SwarmOverviewPayload,
  ): Promise<BridgeResponse<SwarmOverviewResponse>> =>
    call<SwarmOverviewResponse>('overview:swarm', payload);

  const readUsageRollup = (
    payload?: UsageRollupPayload,
  ): Promise<BridgeResponse<HomeUsageRollup>> => call<HomeUsageRollup>('usage:rollup', payload, 30_000);

  const readLocalFile = (payload: FileReadPayload): Promise<BridgeResponse<FileReadResult>> =>
    call<FileReadResult>('file:read', payload);

  const getUpdaterStatus = (): Promise<BridgeResponse<UpdaterStatusSnapshot>> =>
    call<UpdaterStatusSnapshot>('updater:status');

  const checkUpdater = (force?: boolean): Promise<BridgeResponse<UpdaterStatusSnapshot>> =>
    call<UpdaterStatusSnapshot>('updater:check', { force: Boolean(force) }, 20_000);

  const applyUpdate = (): Promise<BridgeResponse<UpdaterApplyResult>> =>
    call<UpdaterApplyResult>('updater:apply', undefined, 60_000);

  const reportFreeze = (payload: FreezeReportPayload): void => {
    if (destroyed) return;
    const binding = win[BRIDGE_BINDING];
    if (typeof binding !== 'function') return;
    const req: BridgeRequest = {
      id: `ff_${++seq}`,
      method: 'telemetry:freeze',
      payload,
    };
    try {
      (binding as (raw: string) => void)(JSON.stringify(req));
    } catch {
      void 0;
    }
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.resolve({ id, ok: false, error: 'Bridge destroyed', status: 499 });
    }
    pending.clear();
    if (win[BRIDGE_RESOLVE_FN] === resolver) {
      delete win[BRIDGE_RESOLVE_FN];
    }
  };

  return {
    call,
    getConfig,
    setConfig,
    memoryRequest,
    readSwarmOverview,
    readUsageRollup,
    readLocalFile,
    getUpdaterStatus,
    checkUpdater,
    applyUpdate,
    reportFreeze,
    destroy,
  };
}
