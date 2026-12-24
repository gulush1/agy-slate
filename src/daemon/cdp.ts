import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface CdpTargetInfo {
  id: string;
  type: string;
  title: string;
  url: string;
  webSocketDebuggerUrl: string;
}

type CdpEventCallback = (params: Record<string, unknown>) => void;
interface PendingCdpCall { timer: ReturnType<typeof setTimeout>; resolve: (value: unknown) => void; reject: (err: Error) => void; }
interface CdpMessage { id?: unknown; method?: unknown; params?: unknown; result?: unknown; error?: { message?: unknown }; }

const TARGET_LIST_TIMEOUT_MS = 4000;
const CONNECT_TIMEOUT_MS = 5000;
const DEFAULT_SEND_TIMEOUT_MS = 10000;
const MAX_CDP_MESSAGE_BYTES = 16 * 1024 * 1024;
const REJECTED_SCHEME_RE = /^(?:devtools|data|about|chrome|chrome-extension|edge|blob|plugin):/i;
const REJECTED_TITLE_RE = /^(?:untitled|launchpad)$/i;
const LAUNCHPAD_URL_RE = /\/launchpad(?:\.html)?(?:[?#]|$)/i;
const APP_SCHEME_RE = /^(?:vscode-file|app):\/\//i;
const FILE_HOST_RE = /^file:\/\//i;
const FILE_ALLOW_RE = /(?:workbench|antigravity)/i;
const LOOPBACK_HTTP_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i;
const EXCLUDED_HTTP_PATH_RE = /^\/(?:viewer|sandbox|stream|api)(?:\/|$)/i;
const ANTIGRAVITY_TITLE_RE = /\bantigravity\b/i;
const LOOPBACK_TITLE_RE = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;
const EVAL_ESCAPE_RE = /[<>/\u2028\u2029]/g;
const EVAL_ESCAPE_MAP: Record<string, string> = { '<': '\\u003c', '>': '\\u003e', '/': '\\/', '\u2028': '\\u2028', '\u2029': '\\u2029' };

function parsePort(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const port = Number.parseInt(trimmed, 10);
  return port >= 1 && port <= 65535 ? port : null;
}

function isValidWsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function getDevToolsPortFile(): string {
  return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Antigravity', 'DevToolsActivePort');
}

export function discoverCdpPort(): number | null {
  const envPort = process.env.AG_CDP_PORT;
  if (typeof envPort === 'string' && envPort.trim()) return parsePort(envPort);
  try {
    return parsePort(fs.readFileSync(getDevToolsPortFile(), 'utf8').split(/\r?\n/, 1)[0] ?? '');
  } catch {
    return null;
  }
}

export function isEligibleTarget(target: Partial<CdpTargetInfo>): boolean {
  if (target.type !== 'page' || !isValidWsUrl(target.webSocketDebuggerUrl)) return false;
  const url = typeof target.url === 'string' ? target.url.trim() : '';
  const title = typeof target.title === 'string' ? target.title.trim() : '';
  if (!url || REJECTED_SCHEME_RE.test(url) || REJECTED_TITLE_RE.test(title) || LAUNCHPAD_URL_RE.test(url)) return false;
  if (APP_SCHEME_RE.test(url)) return true;
  if (FILE_HOST_RE.test(url)) return FILE_ALLOW_RE.test(url);
  if (!LOOPBACK_HTTP_RE.test(url)) return false;
  try {
    const parsed = new URL(url);
    if (EXCLUDED_HTTP_PATH_RE.test(parsed.pathname)) return false;
    if (ANTIGRAVITY_TITLE_RE.test(title)) return true;
    return parsed.protocol === 'https:' && (title === '' || LOOPBACK_TITLE_RE.test(title));
  } catch {
    return false;
  }
}

export async function listTargets(port: number): Promise<CdpTargetInfo[]> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return [];
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(TARGET_LIST_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`CDP target list failed with HTTP ${res.status}`);
  const data = (await res.json()) as unknown;
  if (!Array.isArray(data)) return [];
  return data.filter((item): item is CdpTargetInfo => {
    if (typeof item !== 'object' || item === null) return false;
    const r = item as Partial<CdpTargetInfo>;
    return typeof r.id === 'string' && typeof r.type === 'string' && typeof r.title === 'string' && typeof r.url === 'string' && typeof r.webSocketDebuggerUrl === 'string';
  });
}

export function serializeJsonForEval(val: unknown): string {
  return (val === undefined ? 'null' : JSON.stringify(val)).replace(EVAL_ESCAPE_RE, (ch) => EVAL_ESCAPE_MAP[ch] ?? ch);
}

export class CdpSession {
  private ws: WebSocket | null = null;
  private closed = true;
  private connected = false;
  private nextId = 0;
  private readonly pending = new Map<number, PendingCdpCall>();
  private readonly listeners = new Map<string, Set<CdpEventCallback>>();
  private readonly closeListeners = new Set<() => void>();

  async connect(wsUrl: string): Promise<void> {
    if (!isValidWsUrl(wsUrl)) throw new Error('Invalid CDP WebSocket URL');
    this.close();
    const socket = new WebSocket(wsUrl);
    this.ws = socket;
    this.closed = false;
    this.connected = false;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (message: string): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.ws === socket) this.handleDisconnect(false);
        if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
          try { socket.close(); } catch { void 0; }
        }
        reject(new Error(message));
      };
      const timer = setTimeout(() => fail('CDP WebSocket connect timeout'), CONNECT_TIMEOUT_MS);
      socket.addEventListener('open', () => {
        if (settled) return;
        settled = true;
        this.connected = true;
        clearTimeout(timer);
        resolve();
      }, { once: true });
      socket.addEventListener('error', () => fail('CDP WebSocket connect failed'), { once: true });
      socket.addEventListener('close', () => fail('CDP WebSocket closed before open'), { once: true });
      socket.addEventListener('message', (event) => {
        if (typeof event.data === 'string') this.handleMessage(event.data);
      });
      const onPostDisconnect = (): void => { if (settled && this.ws === socket) this.handleDisconnect(); };
      socket.addEventListener('close', onPostDisconnect);
      socket.addEventListener('error', onPostDisconnect);
    });
  }

  send<T = unknown>(method: string, params?: Record<string, unknown>, timeoutMs: number = DEFAULT_SEND_TIMEOUT_MS): Promise<T> {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP session closed'));
    }
    const id = ++this.nextId;
    const payload = params === undefined ? { id, method } : { id, method, params };
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.delete(id)) return;
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { timer, resolve: resolve as (value: unknown) => void, reject });
      try {
        this.ws?.send(JSON.stringify(payload));
      } catch (err) {
        if (!this.pending.delete(id)) return;
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  onEvent(method: string, cb: CdpEventCallback): () => void {
    const existing = this.listeners.get(method);
    const targetSet = existing ?? new Set<CdpEventCallback>();
    if (!existing) this.listeners.set(method, targetSet);
    targetSet.add(cb);
    return () => {
      targetSet.delete(cb);
      if (targetSet.size === 0) this.listeners.delete(method);
    };
  }

  onClose(cb: () => void): () => void {
    this.closeListeners.add(cb);
    return () => { this.closeListeners.delete(cb); };
  }

  close(): void {
    const socket = this.ws;
    this.handleDisconnect();
    if (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)) {
      try { socket.close(); } catch { void 0; }
    }
  }

  isClosed(): boolean {
    return this.closed;
  }

  private handleMessage(raw: string): void {
    if (raw.length > MAX_CDP_MESSAGE_BYTES || Buffer.byteLength(raw, 'utf8') > MAX_CDP_MESSAGE_BYTES) return;
    let msg: CdpMessage;
    try {
      msg = JSON.parse(raw) as CdpMessage;
    } catch {
      return;
    }
    if (typeof msg.id === 'number') {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) entry.reject(new Error(typeof msg.error.message === 'string' ? msg.error.message : 'CDP command error'));
      else entry.resolve(msg.result);
      return;
    }
    if (typeof msg.method !== 'string') return;
    const callbacks = this.listeners.get(msg.method);
    if (!callbacks) return;
    const params = typeof msg.params === 'object' && msg.params !== null ? (msg.params as Record<string, unknown>) : {};
    for (const cb of Array.from(callbacks)) {
      try { cb(params); } catch { void 0; }
    }
  }

  private handleDisconnect(notifyListeners = this.connected): void {
    if (this.closed && !this.ws) return;
    const shouldNotify = notifyListeners && this.connected;
    this.closed = true;
    this.connected = false;
    this.ws = null;
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('CDP session closed'));
    }
    this.pending.clear();
    if (!shouldNotify) return;
    for (const cb of Array.from(this.closeListeners)) {
      try { cb(); } catch { void 0; }
    }
  }
}
