// Slate (agy-slate) Native Sidecar Daemon (sidecars/daemon/main.mjs)
// - Auto-discovers DevToolsActivePort across Windows/macOS/Linux + fast Target.setDiscoverTargets push
// - Registers Page.addScriptToEvaluateOnNewDocument + Runtime.evaluate (survives Ctrl+Shift+R reloads with zero app.asar touch)
// - Serves lazy MetricsStore + DesktopUsage snapshots over __agPrismMetricsCall & __agPrismUsageCall (120s idle release, 0 idle CPU)
// - Manages 6 live channels (Ch1 Main, Ch2 Omni, Ch6 Inline Diff, Ch9 Settings, Ch10 Mascot, Ch12 Home Studio) & 5 active bindings

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFile, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { OmniServer, OMNI_BINDING, isBlockedUncPath } from '../../vendor/omni-viewer/omni-server.mjs';
import {
  buildRendererRpcExpression,
  extractModelLabelMap,
  normalizeRendererUserStatus,
  normalizeRendererQuotaSummary,
  normalizeRendererSummaries,
  normalizeRendererTrajectory,
} from '../../vendor/pulse-dashboard/sidecars/panel/renderer-rpc-adapter.mjs';
import { discoverLocalConversations } from '../../vendor/pulse-dashboard/sidecars/panel/local-conversations.mjs';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');
const defaultCdp = require(path.join(DEFAULT_ROOT_DIR, 'cdp.js'));
const {
  MEMORY_BINDING: BRIDGE_MEMORY_BINDING,
  handleMemoryBridgeCall,
  isMemoryPluginInstalled,
} = require(path.join(DEFAULT_ROOT_DIR, 'lib', 'memory-bridge.cjs'));
const { handleOverviewNativeCall } = require(
  path.join(DEFAULT_ROOT_DIR, 'lib', 'overview-bridge.cjs')
);
const { createAutoUpdater } = require(
  path.join(DEFAULT_ROOT_DIR, 'lib', 'auto-updater.cjs')
);

export const METRICS_BINDING = '__agPrismMetricsCall';
export const USAGE_BINDING = '__agPrismUsageCall';
export const FREEZE_REPORT_BINDING = '__agPrismReportFreeze';
export const INLINE_DIFF_BINDING = defaultCdp?.INLINE_DIFF_BINDING || '__agPrismInlineDiffCall';
export const MEMORY_BINDING = BRIDGE_MEMORY_BINDING || defaultCdp?.MEMORY_BINDING || '__agPrismMemoryCall';
export { OmniServer, OMNI_BINDING };

const MEMORY_BRIDGE_MAX_PAYLOAD_BYTES = 256 * 1024;

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RPC_ROUTE_STORAGE = new AsyncLocalStorage();
const USAGE_CACHE_MAX_BYTES = 4 * 1024 * 1024;
const FREEZE_LOG_MAX_BYTES = 2 * 1024 * 1024;
const USAGE_CACHE_MAX_PER_SCOPE = 1200;
const USAGE_CACHE_MAX_SCOPES = 32;
const USAGE_CACHE_MAX_TOTAL_RECORDS = 2400;
const LOCAL_COLD_WAKEUP_CAP = 0;
const FORBIDDEN_SCOPE_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export function resolveUsageCachePath(customPath = null) {
  if (typeof customPath === 'string' && customPath.trim()) {
    return path.resolve(customPath.trim());
  }
  const envPath = typeof process.env.PRISM_USAGE_CACHE_PATH === 'string' ? process.env.PRISM_USAGE_CACHE_PATH.trim() : '';
  if (envPath) {
    return path.resolve(envPath);
  }
  return path.join(os.homedir(), '.gemini', 'config', 'obsidian-prism-usage-rollup-cache.json');
}

function sanitizeScopeSegment(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  try {
    s = decodeURIComponent(s);
  } catch {}
  // VS Code Remote-SSH sometimes hex-encodes authority JSON (e.g. {"hostName":"prod-box"})
  if (/^[0-9a-f]{8,}$/i.test(s) && s.length % 2 === 0 && s.length <= 512) {
    try {
      const decoded = Buffer.from(s, 'hex').toString('utf8');
      if (decoded.startsWith('{') && decoded.endsWith('}')) {
        const parsed = JSON.parse(decoded);
        const hostCand = parsed?.hostName || parsed?.host || parsed?.authority || '';
        if (typeof hostCand === 'string' && hostCand.trim()) s = hostCand.trim();
      }
    } catch {}
  }
  const clean = s
    .toLowerCase()
    .replace(/[^a-z0-9._:@-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!clean || FORBIDDEN_SCOPE_SEGMENTS.has(clean)) return '';
  return clean;
}

export function normalizeUsageScopeKey(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (low === 'local') return 'local';
  if (low.startsWith('ssh:')) {
    const host = sanitizeScopeSegment(s.slice(4));
    return host ? `ssh:${host}` : '';
  }
  if (low.startsWith('remote:')) {
    const id = sanitizeScopeSegment(s.slice(7));
    return id ? `remote:${id}` : '';
  }
  const fromUri = extractScopeKeyFromUri(s);
  if (fromUri) return fromUri;
  const fromTitle = extractScopeKeyFromTitle(s);
  if (fromTitle) return fromTitle;
  return '';
}

export function extractScopeKeyFromUri(rawUri) {
  let s = String(rawUri || '').trim();
  if (!s) return '';
  try {
    s = decodeURIComponent(s);
  } catch {}
  const qm = s.match(/[?&#]remoteAuthority=([^&#\s]+)/i);
  const candidate = qm && qm[1] ? qm[1] : s;
  const sshMatch = candidate.match(/(?:^|vscode-remote:\/\/)ssh-remote\+([^/&#?\s]+)/i);
  if (sshMatch && sshMatch[1]) {
    const host = sanitizeScopeSegment(sshMatch[1]);
    return host ? `ssh:${host}` : '';
  }
  const remoteMatch = candidate.match(/(?:^|vscode-remote:\/\/)([a-z0-9_-]+)\+([^/&#?\s]+)/i);
  if (remoteMatch && remoteMatch[1] && remoteMatch[2]) {
    const kind = sanitizeScopeSegment(remoteMatch[1]);
    const target = sanitizeScopeSegment(remoteMatch[2]);
    if (kind === 'ssh-remote') return target ? `ssh:${target}` : '';
    const combined = sanitizeScopeSegment(`${kind}-${target}`);
    return combined ? `remote:${combined}` : '';
  }
  return '';
}

export function extractScopeKeyFromTitle(rawTitle) {
  const s = String(rawTitle || '').trim();
  if (!s) return '';
  const sshMatch = s.match(/\[SSH:\s*([^\]]+)\]/i);
  if (sshMatch && sshMatch[1]) {
    const host = sanitizeScopeSegment(sshMatch[1]);
    return host ? `ssh:${host}` : '';
  }
  const remMatch = s.match(/\[(WSL|Dev Container|Codespaces|Tunnel|Remote):\s*([^\]]+)\]/i);
  if (remMatch && remMatch[1] && remMatch[2]) {
    const combined = sanitizeScopeSegment(`${remMatch[1]}-${remMatch[2]}`);
    return combined ? `remote:${combined}` : '';
  }
  return '';
}

function inferRemoteScopeFromSummariesOrItems(records) {
  if (!Array.isArray(records) || records.length === 0) return '';
  let remoteScope = '';
  let remoteCount = 0;
  let localFileCount = 0;
  for (const item of records) {
    if (!item || typeof item !== 'object') continue;
    const uris = [];
    if (Array.isArray(item.workspaces)) {
      for (const w of item.workspaces) {
        if (typeof w === 'string' && w) uris.push(w);
        else if (w && typeof w === 'object') {
          const u = w.workspaceFolderAbsoluteUri || w.gitRootAbsoluteUri || w.uri || w.path || '';
          if (u) uris.push(String(u));
        }
      }
    }
    for (const single of [item.workspaceUri, item.workspacePath, item.workspace]) {
      if (typeof single === 'string' && single) uris.push(single);
    }
    let itemRemote = '';
    let itemLocal = false;
    for (const u of uris) {
      const sc = extractScopeKeyFromUri(u);
      if (sc) {
        itemRemote = sc;
        break;
      }
      if (/^file:\/\//i.test(u) || /^[a-z]:[\\/]/i.test(u)) {
        itemLocal = true;
      }
    }
    if (itemRemote) {
      if (!remoteScope) remoteScope = itemRemote;
      remoteCount += 1;
    } else if (itemLocal) {
      localFileCount += 1;
    }
  }
  if (remoteScope && remoteCount > 0 && remoteCount >= localFileCount) {
    return remoteScope;
  }
  return '';
}

export function resolveUsageScopeKey({ explicitScopeKey = '', entry = null, items = null, summaries = null } = {}) {
  const explicit = normalizeUsageScopeKey(explicitScopeKey);
  if (explicit && explicit !== 'local') return explicit;
  if (entry && typeof entry === 'object') {
    const fromDetected = normalizeUsageScopeKey(entry.detectedScopeKey || entry.scopeKey || '');
    if (fromDetected && fromDetected !== 'local') return fromDetected;
    const fromUrl = extractScopeKeyFromUri(entry.url);
    if (fromUrl) return fromUrl;
    const fromTitle = extractScopeKeyFromTitle(entry.title);
    if (fromTitle) return fromTitle;
  }
  const fromItems = inferRemoteScopeFromSummariesOrItems(items);
  if (fromItems) return fromItems;
  const fromSums = inferRemoteScopeFromSummariesOrItems(summaries);
  if (fromSums) return fromSums;
  if (explicit === 'local') return 'local';
  return 'local';
}

function sanitizeUsageRecord(id, record) {
  if (!record || typeof record !== 'object') return record;
  const self = String(id || record.cascadeId || '').trim().toLowerCase();
  if (!self) return record;
  const pid = String(record.parentId || '').trim().toLowerCase();
  const rid = String(record.rootId || '').trim().toLowerCase();
  const rcid = String(record.rootConversationId || '').trim().toLowerCase();
  const selfParent = Boolean(pid && pid === self);
  const selfRoot = Boolean(rid && rid === self);
  const selfRootConv = Boolean(rcid && rcid === self);
  if (!selfParent && !selfRoot && !selfRootConv) return record;
  const clean = { ...record };
  if (selfParent) clean.parentId = '';
  if (selfRoot) delete clean.rootId;
  if (selfRootConv) delete clean.rootConversationId;
  if (!String(clean.parentId || '').trim()) clean.subagent = false;
  return clean;
}

export function hasRealUsageRecord(record) {
  if (!record || typeof record !== 'object' || !record.days || typeof record.days !== 'object') return false;
  if (Number(record.calls || 0) > 0) return true;
  for (const d of Object.values(record.days)) {
    if (!d || typeof d !== 'object') continue;
    if (Number(d.total || d.tokens || 0) > 0 || Number(d.calls || 0) > 0) return true;
  }
  return false;
}

const SECRET_TOKEN_RE =
  /(sk-[A-Za-z0-9_\-]{6,}|AIza[A-Za-z0-9_\-]{12,}|xai-[A-Za-z0-9_\-]{8,}|ghp_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._\-]{8,})/gi;
const URL_SECRET_QUERY_RE = /([?&](?:token|auth|signature|key|secret)=)[^&\s#"']+/gi;

export function sanitizeSecretText(text) {
  return String(text || '')
    .replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/gi, 'https://***@')
    .replace(URL_SECRET_QUERY_RE, '$1<REDACTED>')
    .replace(SECRET_TOKEN_RE, '***REDACTED***');
}

function serializeJsonForEval(val) {
  const raw = JSON.stringify(val === undefined ? null : val);
  return String(raw).replace(/[<>/\u2028\u2029]/g, (ch) =>
    `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}

function assertNotSymlinkSync(targetPath, label = 'path') {
  try {
    const st = fs.lstatSync(targetPath);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing symbolic link ${label}: ${targetPath}`);
    }
    return st;
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

export function writeFileAtomicSync(targetPath, content, { mode = 0o600 } = {}) {
  const resolvedTarget = path.resolve(targetPath);
  const dir = path.dirname(resolvedTarget);
  const dirStat = assertNotSymlinkSync(dir, 'target directory');
  if (dirStat && !dirStat.isDirectory()) {
    throw new Error(`Target parent is not a directory: ${dir}`);
  }
  assertNotSymlinkSync(resolvedTarget, 'target file');

  const base = path.basename(resolvedTarget);
  const tmpName = `.${base}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const tmpPath = path.join(dir, tmpName);
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, 'wx', mode);
    fs.writeFileSync(fd, content, 'utf8');
    try { fs.fsyncSync(fd); } catch {}
    fs.closeSync(fd);
    fd = null;
    try { fs.chmodSync(tmpPath, mode); } catch {}
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }

  try {
    assertNotSymlinkSync(dir, 'target directory');
    assertNotSymlinkSync(resolvedTarget, 'target file');
    let renamed = false;
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        fs.renameSync(tmpPath, resolvedTarget);
        renamed = true;
        break;
      } catch (err) {
        lastErr = err;
        if (process.platform !== 'win32' || !['EBUSY', 'EPERM', 'EACCES', 'EEXIST'].includes(err?.code)) {
          throw err;
        }
      }
    }
    if (!renamed) {
      if (process.platform === 'win32' && ['EBUSY', 'EPERM', 'EACCES', 'EEXIST'].includes(lastErr?.code)) {
        assertNotSymlinkSync(dir, 'target directory');
        assertNotSymlinkSync(resolvedTarget, 'target file');
        fs.copyFileSync(tmpPath, resolvedTarget);
        try { fs.unlinkSync(tmpPath); } catch {}
      } else {
        throw lastErr;
      }
    }
    assertNotSymlinkSync(resolvedTarget, 'target file');
    try { fs.chmodSync(resolvedTarget, mode); } catch {}
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

function isPathWithinRoot(rootPath, candidatePath, allowEqual = false) {
  const rel = path.relative(rootPath, candidatePath);
  if (rel === '') return allowEqual;
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

const INLINE_DIFF_MAX_URI_LENGTH = 2048;
const INLINE_DIFF_MAX_PAYLOAD_BYTES = 16384;
const INLINE_DIFF_MAX_DIFF_LINES = 120;
const INLINE_DIFF_MAX_SNAPSHOT_LINES = 80;
const INLINE_DIFF_MAX_LINE_CHARS = 240;
const INLINE_DIFF_MAX_READ_BYTES = 24 * 1024;
const INLINE_DIFF_GIT_MAX_BUFFER = 512 * 1024;
const INLINE_DIFF_REV_PARSE_TIMEOUT_MS = 3000;
const INLINE_DIFF_GIT_DIFF_TIMEOUT_MS = 4500;
const INLINE_DIFF_MAX_GIT_POINTER_BYTES = 4096;

const INLINE_DIFF_SENSITIVE_BASENAMES = new Set([
  'config.json',
  'model-hub.config.json',
  'secrets.json',
  'credentials.json',
  'auth.json',
  'token.json',
  'mcp_config.json',
  'transcript.jsonl',
  'transcript_full.jsonl',
  'state.vscdb',
  '.claude.json',
  'keys.txt',
  '.npmrc',
  '.pypirc',
  '.git-credentials',
  '.netrc',
  'kubeconfig',
  'cookies',
  'cookies-journal',
  'login data',
  'login data-journal',
  'local state',
  'web data',
]);

const INLINE_DIFF_SENSITIVE_EXTS = new Set([
  '.env',
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.kdbx',
  '.jks',
  '.keystore',
  '.ppk',
  '.ovpn',
  '.vscdb',
  '.sqlite',
  '.sqlite3',
  '.db',
]);

const INLINE_DIFF_SENSITIVE_DIRS = new Set([
  '.ssh',
  '.aws',
  '.gnupg',
  '.kube',
  '.gemini',
  '.azure',
  '.claude',
  '.codex',
]);

const INLINE_DIFF_SENSITIVE_SSH_KEYS = new Set([
  'id_rsa',
  'id_ed25519',
  'id_ecdsa',
  'id_dsa',
  'id_ed25519_sk',
  'id_ecdsa_sk',
]);

const INLINE_DIFF_SENSITIVE_SYS_PREFIX_RE =
  /^(?:\/(?:proc|sys|dev|etc)(?:\/|$)|(?:[a-z]:)?\/(?:windows|program files(?: \(x86\))?|programdata)(?:\/|$))/;

const INLINE_DIFF_SENSITIVE_SUBPATH_RE =
  /(?:^|\/)(?:\.config\/(?:gcloud|gh)|appdata\/roaming|appdata\/local\/google|library\/application support\/google|library\/keychains)(?:\/|$)/;

const INLINE_DIFF_SENSITIVE_SYS_SUFFIXES = [
  '/etc/shadow',
  '/etc/gshadow',
  '/etc/master.passwd',
  '/etc/sudoers',
  '/windows/system32/config/sam',
  '/windows/system32/config/system',
  '/windows/system32/config/security',
];

function clampPositiveInt(value, fallback, maxAllowed) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(maxAllowed, Math.floor(n));
}

function hasBlockedInlineDiffUnc(rawInput) {
  if (typeof rawInput !== 'string' || !rawInput) return false;
  const s = rawInput.trim();
  if (!s) return false;
  if (isBlockedUncPath(s)) return true;
  if (/^[\\/]{2}/.test(s)) return true;
  if (/^[\\/](?:[?.]+[\\/])+/.test(s)) return true;
  if (/^[\\/]globalroot[\\/]/i.test(s)) return true;
  if (
    /^[\\/](?:global(?:root)?[\\/]+)*(?:unc|device[\\/]+(?:mup|lanmanredirector|webdavredirector|hgfs|vmhgfs|vboxsvr))(?:[\\/]|$)/i.test(
      s
    )
  ) {
    return true;
  }
  return false;
}

function hasDotDotPathSegment(rawPath) {
  if (typeof rawPath !== 'string') return true;
  const parts = rawPath.split(/[\\/]+/);
  return parts.some((seg) => seg === '..');
}

function isSensitiveInlineDiffPath(filePath) {
  if (typeof filePath !== 'string' || !filePath) return true;
  let normalized = filePath.replace(/\\/g, '/');
  while (normalized.endsWith('/')) normalized = normalized.slice(0, -1);
  if (!normalized) return true;
  const lower = normalized.toLowerCase();
  const base = path.posix.basename(lower);
  if (!base) return true;
  const cleanBase = base.replace(/[. ]+$/, '');
  const basesToCheck = cleanBase && cleanBase !== base ? [base, cleanBase] : [base];
  for (const b of basesToCheck) {
    if (b.startsWith('.env')) return true;
    if (b.endsWith('_history')) return true;
    if ((b.startsWith('obsidian-prism-') || b.startsWith('agy-slate-')) && (b.endsWith('.json') || b.endsWith('.json.tmp'))) {
      return true;
    }
    if (INLINE_DIFF_SENSITIVE_BASENAMES.has(b)) return true;
    if (INLINE_DIFF_SENSITIVE_SSH_KEYS.has(b)) return true;
    const ext = path.posix.extname(b);
    if (ext && INLINE_DIFF_SENSITIVE_EXTS.has(ext)) return true;
  }
  const cleanLower = lower.replace(/[. ]+$/, '');
  if (
    INLINE_DIFF_SENSITIVE_SYS_PREFIX_RE.test(lower) ||
    INLINE_DIFF_SENSITIVE_SYS_PREFIX_RE.test(cleanLower) ||
    INLINE_DIFF_SENSITIVE_SUBPATH_RE.test(lower) ||
    INLINE_DIFF_SENSITIVE_SUBPATH_RE.test(cleanLower)
  ) {
    return true;
  }
  const segs = lower.split('/').filter(Boolean);
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (INLINE_DIFF_SENSITIVE_DIRS.has(seg)) return true;
    if (i < segs.length - 1 && seg === '.git') return true;
  }
  for (const suffix of INLINE_DIFF_SENSITIVE_SYS_SUFFIXES) {
    if (lower === suffix || lower.endsWith(suffix) || cleanLower === suffix || cleanLower.endsWith(suffix)) {
      return true;
    }
  }
  return false;
}

function truncateInlineDiffLine(text, maxChars = INLINE_DIFF_MAX_LINE_CHARS) {
  const s = String(text ?? '');
  if (s.length <= maxChars) return s;
  return `${s.slice(0, Math.max(0, maxChars - 1))}…`;
}

function resolveInlineDiffCandidatePath(rawUri) {
  if (typeof rawUri !== 'string') {
    return { ok: false, error: 'invalid_uri' };
  }
  const raw = rawUri.trim();
  if (!raw || raw.length > INLINE_DIFF_MAX_URI_LENGTH) {
    return { ok: false, error: 'invalid_uri' };
  }
  if (/[\x00-\x1f\x7f]/.test(raw) || /%00/i.test(raw)) {
    return { ok: false, error: 'invalid_uri' };
  }
  if (hasBlockedInlineDiffUnc(raw)) {
    return { ok: false, error: 'blocked_unc' };
  }

  let candidatePath = '';
  if (/^file:/i.test(raw)) {
    if (!/^file:\/\//i.test(raw)) {
      return { ok: false, error: 'invalid_uri' };
    }
    const afterScheme = raw.slice(7);
    const rawPathPart = afterScheme.split(/[?#]/, 1)[0];
    if (!rawPathPart.startsWith('/')) {
      return { ok: false, error: 'blocked_unc' };
    }
    if (hasDotDotPathSegment(rawPathPart)) {
      return { ok: false, error: 'blocked_traversal' };
    }
    let decodedPart;
    try {
      decodedPart = decodeURIComponent(rawPathPart);
    } catch {
      return { ok: false, error: 'invalid_uri' };
    }
    if (!decodedPart || /[\x00-\x1f\x7f]/.test(decodedPart)) {
      return { ok: false, error: 'invalid_uri' };
    }
    if (
      hasBlockedInlineDiffUnc(decodedPart) ||
      (decodedPart.startsWith('/') && hasBlockedInlineDiffUnc(decodedPart.slice(1)))
    ) {
      return { ok: false, error: 'blocked_unc' };
    }
    if (hasDotDotPathSegment(decodedPart)) {
      return { ok: false, error: 'blocked_traversal' };
    }
    let parsedUrl;
    try {
      parsedUrl = new URL(raw);
    } catch {
      return { ok: false, error: 'invalid_uri' };
    }
    if (parsedUrl.protocol !== 'file:') {
      return { ok: false, error: 'invalid_uri' };
    }
    if (parsedUrl.hostname) {
      return { ok: false, error: 'blocked_unc' };
    }
    if (/^\/[A-Za-z]:[\\/]/.test(decodedPart)) {
      candidatePath = process.platform === 'win32' ? path.resolve(decodedPart.slice(1)) : decodedPart;
    } else if (decodedPart.startsWith('/')) {
      candidatePath = decodedPart;
    } else {
      return { ok: false, error: 'invalid_uri' };
    }
  } else {
    const isWinDriveAbs = /^[A-Za-z]:[\\/]/.test(raw);
    if (!isWinDriveAbs && /^[A-Za-z][A-Za-z0-9+.-]*:/.test(raw)) {
      return { ok: false, error: 'invalid_uri' };
    }
    if (hasDotDotPathSegment(raw)) {
      return { ok: false, error: 'blocked_traversal' };
    }
    if (!isWinDriveAbs && !raw.startsWith('/')) {
      return { ok: false, error: 'invalid_uri' };
    }
    candidatePath = isWinDriveAbs && process.platform === 'win32' ? path.resolve(raw) : raw;
  }

  if (hasBlockedInlineDiffUnc(candidatePath)) {
    return { ok: false, error: 'blocked_unc' };
  }
  if (isSensitiveInlineDiffPath(candidatePath)) {
    return { ok: false, error: 'blocked_sensitive' };
  }
  if (process.platform === 'win32') {
    if (!/^[A-Za-z]:[\\/]/.test(candidatePath)) {
      return { ok: false, error: 'invalid_uri' };
    }
    if (candidatePath.slice(2).includes(':')) {
      return { ok: false, error: 'invalid_uri' };
    }
  } else if (!candidatePath.startsWith('/')) {
    return { ok: false, error: 'invalid_uri' };
  }
  return { ok: true, candidatePath };
}

function resolveSafeGitCwd() {
  const tmp = os.tmpdir();
  if (typeof tmp !== 'string' || !tmp || tmp.includes('\0') || hasBlockedInlineDiffUnc(tmp)) {
    return null;
  }
  try {
    const realTmp = canonicalRealpathSync(tmp);
    const st = fs.lstatSync(realTmp);
    if (st.isSymbolicLink() || !st.isDirectory() || hasBlockedInlineDiffUnc(realTmp)) return null;
    return realTmp;
  } catch {
    return null;
  }
}

function execGitInlineDiff(
  args,
  { timeoutMs = INLINE_DIFF_REV_PARSE_TIMEOUT_MS, maxBuffer = INLINE_DIFF_GIT_MAX_BUFFER } = {}
) {
  const safeCwd = resolveSafeGitCwd();
  if (!safeCwd) {
    return Promise.resolve({ ok: false, code: 'INVALID_CWD', stdout: '' });
  }
  const fullArgs = [
    '--no-optional-locks',
    '--literal-pathspecs',
    '-c',
    'protocol.ext.allow=never',
    '-c',
    'submodule.recurse=false',
    '-c',
    'core.fsmonitor=false',
    '-c',
    'core.pager=cat',
    '-c',
    'diff.external=',
    ...args,
  ];
  return new Promise((resolve) => {
    execFile(
      'git',
      fullArgs,
      {
        cwd: safeCwd,
        encoding: 'utf8',
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_LITERAL_PATHSPECS: '1',
          GIT_OPTIONAL_LOCKS: '0',
          NoDefaultCurrentDirectoryInExePath: '1',
        },
      },
      (err, stdout) => {
        resolve({
          ok: !err,
          code: err?.code || null,
          stdout: typeof stdout === 'string' ? stdout : '',
        });
      }
    );
  });
}

function unescapeGitQuotedPath(rawToken) {
  if (typeof rawToken !== 'string') return '';
  let s = rawToken.trim();
  if (!s) return '';
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    s = s.slice(1, -1);
    const bytes = [];
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if (ch === '\\' && i + 1 < s.length) {
        const next = s[i + 1];
        if (next >= '0' && next <= '7') {
          let oct = next;
          if (i + 2 < s.length && s[i + 2] >= '0' && s[i + 2] <= '7') {
            oct += s[i + 2];
            if (i + 3 < s.length && s[i + 3] >= '0' && s[i + 3] <= '7') {
              oct += s[i + 3];
            }
          }
          bytes.push(parseInt(oct, 8) & 0xff);
          i += oct.length;
          continue;
        }
        const escMap = { n: 0x0a, r: 0x0d, t: 0x09, b: 0x08, f: 0x0c, a: 0x07, v: 0x0b, '"': 0x22, '\\': 0x5c };
        if (Object.prototype.hasOwnProperty.call(escMap, next)) {
          bytes.push(escMap[next]);
        } else {
          const encoded = Buffer.from(next, 'utf8');
          for (const b of encoded) bytes.push(b);
        }
        i += 1;
      } else {
        const encoded = Buffer.from(ch, 'utf8');
        for (const b of encoded) bytes.push(b);
      }
    }
    return Buffer.from(bytes).toString('utf8');
  }
  return s;
}

function stripGitDiffPrefix(p) {
  const s = unescapeGitQuotedPath(p);
  if (!s || s === '/dev/null') return '';
  return s.replace(/^(?:a|b|i|w|c|o|1|2)\//, '');
}

function parseDiffGitHeaderPaths(line) {
  const rest = line.slice('diff --git '.length).trim();
  if (!rest) return null;
  const candidates = [];
  const tokens = [];
  let idx = 0;
  while (idx < rest.length && tokens.length < 3) {
    while (idx < rest.length && rest[idx] === ' ') idx += 1;
    if (idx >= rest.length) break;
    if (rest[idx] === '"') {
      let end = idx + 1;
      while (end < rest.length) {
        if (rest[end] === '\\' && end + 1 < rest.length) {
          end += 2;
          continue;
        }
        if (rest[end] === '"') {
          end += 1;
          break;
        }
        end += 1;
      }
      tokens.push(rest.slice(idx, end));
      idx = end;
    } else {
      let end = idx;
      while (end < rest.length && rest[end] !== ' ') end += 1;
      tokens.push(rest.slice(idx, end));
      idx = end;
    }
  }
  if (tokens.length === 2 && idx >= rest.length) {
    const p1 = stripGitDiffPrefix(tokens[0]);
    const p2 = stripGitDiffPrefix(tokens[1]);
    if (p1) candidates.push(p1);
    if (p2) candidates.push(p2);
  }
  let splitPos = rest.indexOf(' b/');
  while (splitPos !== -1) {
    const left = stripGitDiffPrefix(rest.slice(0, splitPos));
    const right = stripGitDiffPrefix(rest.slice(splitPos + 1));
    if (left) candidates.push(left);
    if (right) candidates.push(right);
    splitPos = rest.indexOf(' b/', splitPos + 3);
  }
  return candidates.length > 0 ? candidates : null;
}

function isBlockedDiffHeaderPath(relPath) {
  if (typeof relPath !== 'string' || !relPath) return true;
  if (/[\x00-\x1f\x7f]/.test(relPath)) return true;
  if (hasBlockedInlineDiffUnc(relPath) || hasDotDotPathSegment(relPath)) return true;
  if (isSensitiveInlineDiffPath(relPath)) return true;
  return false;
}

function makeBlockedDiffParseResult() {
  return {
    ok: false,
    reason: 'blocked',
    blocked: true,
    isBinary: false,
    additions: 0,
    deletions: 0,
    truncated: false,
    focusedByHint: false,
    lines: [],
  };
}

function parseInlineUnifiedDiff(rawDiff, { maxLines = INLINE_DIFF_MAX_DIFF_LINES, maxLineChars = INLINE_DIFF_MAX_LINE_CHARS, hints = null } = {}) {
  const normalized = String(rawDiff || '').replace(/\r\n/g, '\n');
  const rawLines = normalized.split('\n');
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
    rawLines.pop();
  }
  const hunks = [];
  let curHunk = null;
  let additions = 0;
  let deletions = 0;
  let isBinary = false;
  let inHunk = false;
  let seenDiffHeaders = 0;
  let oldLn = 1;
  let newLn = 1;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    if (line.startsWith('diff --git ')) {
      if (seenDiffHeaders >= 1) {
        break;
      }
      seenDiffHeaders += 1;
      inHunk = false;
      curHunk = null;
      const headerPaths = parseDiffGitHeaderPaths(line);
      if (!headerPaths || headerPaths.some((p) => isBlockedDiffHeaderPath(p))) {
        return makeBlockedDiffParseResult();
      }
      continue;
    }
    if (!inHunk) {
      if (seenDiffHeaders >= 1 || /^(?:---|\+\+\+)\s+"?(?:a|b)\//.test(line)) {
        if (line.startsWith('--- ') || line.startsWith('+++ ')) {
          const rawHeaderPath = line.slice(4).split('\t', 1)[0].trim();
          if (rawHeaderPath && rawHeaderPath !== '/dev/null') {
            const p = stripGitDiffPrefix(rawHeaderPath);
            if (!p || isBlockedDiffHeaderPath(p)) {
              return makeBlockedDiffParseResult();
            }
          }
          continue;
        }
        if (seenDiffHeaders >= 1) {
          const metaPrefix = /^(?:rename from |rename to |copy from |copy to )/.exec(line);
          if (metaPrefix) {
            const p = unescapeGitQuotedPath(line.slice(metaPrefix[0].length));
            if (!p || isBlockedDiffHeaderPath(p)) {
              return makeBlockedDiffParseResult();
            }
            continue;
          }
        }
      }
      if ((line.startsWith('Binary files ') && line.endsWith(' differ')) || line === 'GIT binary patch') {
        if (line.startsWith('Binary files ')) {
          const bm = /^Binary files (.+) and (.+) differ$/.exec(line);
          if (bm) {
            const p1 = stripGitDiffPrefix(bm[1]);
            const p2 = stripGitDiffPrefix(bm[2]);
            if ((p1 && isBlockedDiffHeaderPath(p1)) || (p2 && isBlockedDiffHeaderPath(p2))) {
              return makeBlockedDiffParseResult();
            }
          }
        }
        isBinary = true;
        break;
      }
      const hm = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(line);
      if (!hm) continue;
      inHunk = true;
      oldLn = Number(hm[1]);
      newLn = Number(hm[2]);
      curHunk = {
        idx: hunks.length,
        adds: 0,
        dels: 0,
        rows: [{ kind: 'hunk', ln: '', sign: '@@', text: truncateInlineDiffLine(line, maxLineChars) }],
      };
      hunks.push(curHunk);
      continue;
    }

    const hm = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(line);
    if (hm) {
      oldLn = Number(hm[1]);
      newLn = Number(hm[2]);
      curHunk = {
        idx: hunks.length,
        adds: 0,
        dels: 0,
        rows: [{ kind: 'hunk', ln: '', sign: '@@', text: truncateInlineDiffLine(line, maxLineChars) }],
      };
      hunks.push(curHunk);
      continue;
    }
    if (line.startsWith('\\')) {
      continue;
    }
    if (line.startsWith('+')) {
      additions += 1;
      if (curHunk) {
        curHunk.adds += 1;
        curHunk.rows.push({ kind: 'add', ln: String(newLn), sign: '+', text: truncateInlineDiffLine(line.slice(1), maxLineChars) });
      }
      newLn += 1;
    } else if (line.startsWith('-')) {
      deletions += 1;
      if (curHunk) {
        curHunk.dels += 1;
        curHunk.rows.push({ kind: 'del', ln: String(oldLn), sign: '-', text: truncateInlineDiffLine(line.slice(1), maxLineChars) });
      }
      oldLn += 1;
    } else if (line.startsWith(' ') || line === '') {
      if (curHunk) {
        curHunk.rows.push({
          kind: 'ctx',
          ln: String(newLn),
          sign: ' ',
          text: truncateInlineDiffLine(line.startsWith(' ') ? line.slice(1) : '', maxLineChars),
        });
      }
      oldLn += 1;
      newLn += 1;
    }
  }

  if (isBinary) {
    return { blocked: false, isBinary: true, additions: 0, deletions: 0, truncated: false, focusedByHint: false, lines: [] };
  }

  let totalRowCount = 0;
  for (let i = 0; i < hunks.length; i += 1) totalRowCount += hunks[i].rows.length;

  const hintAdd = Math.max(0, Number(hints?.additions) || 0);
  const hintDel = Math.max(0, Number(hints?.deletions) || 0);
  const useHintFocus = totalRowCount > maxLines && hunks.length > 1 && (hintDel > 0 || hintAdd > 0);

  if (!useHintFocus) {
    const lines = [];
    for (let i = 0; i < hunks.length && lines.length < maxLines; i += 1) {
      const rows = hunks[i].rows;
      for (let j = 0; j < rows.length && lines.length < maxLines; j += 1) {
        lines.push(rows[j]);
      }
    }
    return { blocked: false, isBinary: false, additions, deletions, truncated: totalRowCount > maxLines, focusedByHint: false, lines };
  }

  const scored = hunks.map((h) => {
    let score = 0;
    if (hintDel > 0) {
      if (h.dels > 0) score += 10000;
      if (hintAdd > 0 && h.adds > 0 && h.dels > 0) score += 5000;
    } else if (hintAdd > 0 && h.adds > 0 && h.dels === 0) {
      score += 4000;
    }
    score -= Math.abs(h.adds - hintAdd) * 4 + Math.abs(h.dels - hintDel) * 6;
    score -= h.idx * 0.5;
    return { h, score };
  });
  scored.sort((a, b) => b.score - a.score);

  const firstDelHunkIdx = hintDel > 0 ? hunks.findIndex((x) => x.dels > 0) : -1;
  const picked = [];
  let used = 0;
  const singleHunkCap = Math.max(48, Math.floor(maxLines * 0.8));
  for (let i = 0; i < scored.length && used < maxLines; i += 1) {
    const h = scored[i].h;
    if (firstDelHunkIdx >= 0 && h.dels === 0 && h.idx < firstDelHunkIdx) continue;
    const rem = maxLines - used;
    if (rem < 4) break;
    const take = Math.min(h.rows.length, picked.length === 0 ? Math.min(rem, Math.max(singleHunkCap, Math.min(h.rows.length, maxLines))) : rem);
    picked.push({ idx: h.idx, slice: h.rows.slice(0, take) });
    used += take;
  }
  picked.sort((a, b) => a.idx - b.idx);

  const lines = [];
  for (let i = 0; i < picked.length; i += 1) {
    for (let j = 0; j < picked[i].slice.length && lines.length < maxLines; j += 1) {
      lines.push(picked[i].slice[j]);
    }
  }
  const skippedLeading = picked.length > 0 && picked[0].idx > 0;
  return {
    blocked: false,
    isBinary: false,
    additions,
    deletions,
    truncated: totalRowCount > lines.length,
    focusedByHint: skippedLeading || (hintDel > 0 && lines.some((r) => r.kind === 'del')),
    lines,
  };
}

function canonicalRealpathSync(targetPath) {
  if (typeof fs.realpathSync.native === 'function') {
    try {
      return fs.realpathSync.native(targetPath);
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR' || err.code === 'EACCES' || err.code === 'EPERM')) {
        throw err;
      }
    }
  }
  return fs.realpathSync(targetPath);
}

const INLINE_DIFF_CACHE_MAX = 48;
const INLINE_DIFF_MAX_CONCURRENCY = 3;
const INLINE_DIFF_MAX_QUEUE = 16;
const INLINE_DIFF_MAX_GIT_CONFIG_BYTES = 64 * 1024;
const INLINE_DIFF_UNSAFE_GIT_CONFIG_FILTER_RE = /(^|\r?\n)\s*\[filter\s+/i;
const INLINE_DIFF_UNSAFE_GIT_CONFIG_FSMONITOR_RE = /\bfsmonitor\s*=/i;

const inlineDiffLruCache = new Map();
const inlineDiffInFlight = new Map();
let inlineDiffActiveCount = 0;
const inlineDiffWaitQueue = [];

function normalizeComparablePath(p) {
  let norm = path.normalize(String(p || ''));
  if (norm.length > 1 && (norm.endsWith(path.sep) || norm.endsWith('/'))) {
    norm = norm.slice(0, -1);
  }
  return process.platform === 'win32' ? norm.toLowerCase() : norm;
}

function isSameCanonicalPath(candidatePath, realPath, allowDarwinSystemRootAlias = false) {
  const a = normalizeComparablePath(candidatePath);
  const b = normalizeComparablePath(realPath);
  if (a === b) return true;
  if (allowDarwinSystemRootAlias && process.platform === 'darwin') {
    if ((a.startsWith('/var/') && `/private${a}` === b) || (a.startsWith('/tmp/') && `/private${a}` === b)) {
      return true;
    }
  }
  return false;
}

function readSmallNoFollowFileSync(filePath, maxBytes) {
  let fd = null;
  try {
    const openFlags =
      process.platform !== 'win32' && typeof fs.constants?.O_NOFOLLOW === 'number'
        ? fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
        : 'r';
    fd = fs.openSync(filePath, openFlags);
    const fdStat = fs.fstatSync(fd);
    if (!fdStat.isFile() || fdStat.size > maxBytes) return null;
    const postStat = fs.lstatSync(filePath);
    if (postStat.isSymbolicLink() || !postStat.isFile()) return null;
    if (process.platform !== 'win32' && (fdStat.ino !== postStat.ino || fdStat.dev !== postStat.dev)) {
      return null;
    }
    const buf = Buffer.alloc(fdStat.size);
    let offset = 0;
    while (offset < fdStat.size) {
      const n = fs.readSync(fd, buf, offset, fdStat.size - offset, offset);
      if (n <= 0) break;
      offset += n;
    }
    return buf.subarray(0, offset).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function resolveValidatedCommonGitDir(realGitDir) {
  const commonPtrPath = path.join(realGitDir, 'commondir');
  let st;
  try {
    st = fs.lstatSync(commonPtrPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return realGitDir;
    return null;
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > INLINE_DIFF_MAX_GIT_POINTER_BYTES) {
    return null;
  }
  const rawCommon = readSmallNoFollowFileSync(commonPtrPath, INLINE_DIFF_MAX_GIT_POINTER_BYTES);
  if (typeof rawCommon !== 'string') return null;
  const trimmed = rawCommon.trim();
  if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed) || hasBlockedInlineDiffUnc(trimmed)) return null;
  const commonPath = path.resolve(realGitDir, trimmed);
  if (hasBlockedInlineDiffUnc(commonPath)) return null;
  try {
    const cst = fs.lstatSync(commonPath);
    if (cst.isSymbolicLink() || !cst.isDirectory()) return null;
    const realCommon = canonicalRealpathSync(commonPath);
    if (hasBlockedInlineDiffUnc(realCommon)) return null;
    const rcst = fs.lstatSync(realCommon);
    if (rcst.isSymbolicLink() || !rcst.isDirectory()) return null;
    if (!isSameCanonicalPath(commonPath, realCommon, path.isAbsolute(trimmed))) return null;
    return realCommon;
  } catch {
    return null;
  }
}

function readGitIndexMtimeSafe(realGitDir) {
  const idxPath = path.join(realGitDir, 'index');
  try {
    const idxSt = fs.lstatSync(idxPath);
    if (idxSt.isSymbolicLink() || !idxSt.isFile()) return null;
    return idxSt.mtimeMs || 0;
  } catch (err) {
    if (err && err.code === 'ENOENT') return 0;
    return null;
  }
}

function findGitRootFast(startDir) {
  let cur = startDir;
  for (let depth = 0; depth < 24 && cur; depth += 1) {
    const gitMarker = path.join(cur, '.git');
    let gst;
    try {
      gst = fs.lstatSync(gitMarker);
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
        const parent = path.dirname(cur);
        if (!parent || parent === cur) break;
        cur = parent;
        continue;
      }
      return null;
    }

    if (gst.isSymbolicLink()) {
      return null;
    }

    let realCur;
    try {
      realCur = canonicalRealpathSync(cur);
    } catch {
      return null;
    }
    if (hasBlockedInlineDiffUnc(realCur)) return null;

    if (gst.isDirectory()) {
      let realGitDir;
      try {
        realGitDir = canonicalRealpathSync(gitMarker);
        const rgst = fs.lstatSync(realGitDir);
        if (rgst.isSymbolicLink() || !rgst.isDirectory()) return null;
      } catch {
        return null;
      }
      if (hasBlockedInlineDiffUnc(realGitDir)) return null;
      if (!isSameCanonicalPath(path.join(realCur, '.git'), realGitDir, false)) return null;
      const commonGitDir = resolveValidatedCommonGitDir(realGitDir);
      if (!commonGitDir) return null;
      const indexMtimeMs = readGitIndexMtimeSafe(realGitDir);
      if (indexMtimeMs === null) return null;
      return { root: realCur, gitDir: realGitDir, commonGitDir, indexMtimeMs };
    }

    if (gst.isFile()) {
      if (gst.size <= 0 || gst.size > INLINE_DIFF_MAX_GIT_POINTER_BYTES) {
        return null;
      }
      const gitPtrRaw = readSmallNoFollowFileSync(gitMarker, INLINE_DIFF_MAX_GIT_POINTER_BYTES);
      if (typeof gitPtrRaw !== 'string') return null;
      const gitPtr = gitPtrRaw.trim();
      const m = /^gitdir:\s*([^\r\n]+)$/i.exec(gitPtr);
      if (!m || !m[1]) return null;
      const rawPtr = m[1].trim();
      if (!rawPtr || /[\x00-\x1f\x7f]/.test(rawPtr) || hasBlockedInlineDiffUnc(rawPtr)) {
        return null;
      }
      const gitDirPath = path.resolve(realCur, rawPtr);
      if (hasBlockedInlineDiffUnc(gitDirPath)) return null;
      let realGitDir;
      try {
        const gdLstat = fs.lstatSync(gitDirPath);
        if (gdLstat.isSymbolicLink() || !gdLstat.isDirectory()) return null;
        realGitDir = canonicalRealpathSync(gitDirPath);
        if (hasBlockedInlineDiffUnc(realGitDir)) return null;
        const rgst = fs.lstatSync(realGitDir);
        if (rgst.isSymbolicLink() || !rgst.isDirectory()) return null;
      } catch {
        return null;
      }
      if (!isSameCanonicalPath(gitDirPath, realGitDir, path.isAbsolute(rawPtr))) {
        return null;
      }
      const commonGitDir = resolveValidatedCommonGitDir(realGitDir);
      if (!commonGitDir) return null;
      const indexMtimeMs = readGitIndexMtimeSafe(realGitDir);
      if (indexMtimeMs === null) return null;
      return { root: realCur, gitDir: realGitDir, commonGitDir, indexMtimeMs };
    }

    return null;
  }
  return null;
}

function hasUnsafeGitConfig(gitDir, commonGitDir = null) {
  const dirs = [];
  if (gitDir) dirs.push(gitDir);
  if (commonGitDir && commonGitDir !== gitDir) dirs.push(commonGitDir);
  for (const dir of dirs) {
    const cfgPath = path.join(dir, 'config');
    let st;
    try {
      st = fs.lstatSync(cfgPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      return true;
    }
    if (st.isSymbolicLink() || !st.isFile() || st.size > INLINE_DIFF_MAX_GIT_CONFIG_BYTES) {
      return true;
    }
    const content = readSmallNoFollowFileSync(cfgPath, INLINE_DIFF_MAX_GIT_CONFIG_BYTES);
    if (typeof content !== 'string') return true;
    if (
      INLINE_DIFF_UNSAFE_GIT_CONFIG_FILTER_RE.test(content) ||
      INLINE_DIFF_UNSAFE_GIT_CONFIG_FSMONITOR_RE.test(content)
    ) {
      return true;
    }
  }
  return false;
}

function getInlineDiffCached(cacheKey) {
  const hit = inlineDiffLruCache.get(cacheKey);
  if (!hit) return null;
  inlineDiffLruCache.delete(cacheKey);
  inlineDiffLruCache.set(cacheKey, hit);
  return hit;
}

function setInlineDiffCached(cacheKey, value) {
  if (!value || !value.ok) return value;
  while (inlineDiffLruCache.size >= INLINE_DIFF_CACHE_MAX) {
    const oldest = inlineDiffLruCache.keys().next().value;
    if (oldest === undefined) break;
    inlineDiffLruCache.delete(oldest);
  }
  inlineDiffLruCache.set(cacheKey, value);
  return value;
}

async function runWithInlineDiffSemaphore(taskFn) {
  if (inlineDiffActiveCount >= INLINE_DIFF_MAX_CONCURRENCY) {
    if (inlineDiffWaitQueue.length >= INLINE_DIFF_MAX_QUEUE) {
      return { ok: false, reason: 'busy', error: 'busy' };
    }
    await new Promise((resolve) => {
      inlineDiffWaitQueue.push(resolve);
    });
  } else {
    inlineDiffActiveCount += 1;
  }
  try {
    return await taskFn();
  } finally {
    const next = inlineDiffWaitQueue.shift();
    if (typeof next === 'function') {
      next();
    } else {
      inlineDiffActiveCount = Math.max(0, inlineDiffActiveCount - 1);
    }
  }
}

function projectInlineDiffEntry(rawEntry, { maxDiffLines, maxSnapshotLines, maxLineChars, hintAdd, hintDel }) {
  if (!rawEntry || !rawEntry.ok) {
    return rawEntry || { ok: false, error: 'read_failed' };
  }
  if (rawEntry.kind === 'binary') {
    return {
      ok: true,
      mode: 'binary',
      fileName: rawEntry.fileName,
      additions: 0,
      deletions: 0,
      truncated: false,
      lines: [],
    };
  }
  if (rawEntry.kind === 'git-diff') {
    const parsed = parseInlineUnifiedDiff(rawEntry.rawDiff, {
      maxLines: maxDiffLines,
      maxLineChars,
      hints: hintAdd > 0 || hintDel > 0 ? { additions: hintAdd, deletions: hintDel } : null,
    });
    if (parsed.ok === false || parsed.blocked) {
      return { ok: false, reason: 'blocked', error: 'blocked' };
    }
    if (parsed.isBinary) {
      return {
        ok: true,
        mode: 'binary',
        fileName: rawEntry.fileName,
        additions: 0,
        deletions: 0,
        truncated: false,
        lines: [],
      };
    }
    return {
      ok: true,
      mode: 'git-diff',
      fileName: rawEntry.fileName,
      additions: parsed.additions,
      deletions: parsed.deletions,
      truncated: parsed.truncated || Boolean(rawEntry.bufferTruncated),
      focused: Boolean(parsed.focusedByHint),
      lines: parsed.lines,
    };
  }
  const textLines = rawEntry.rawText.length > 0 ? rawEntry.rawText.split('\n') : [];
  if (!rawEntry.byteTruncated && textLines.length > 0 && textLines[textLines.length - 1] === '') {
    textLines.pop();
  }
  const lineTruncated = textLines.length > maxSnapshotLines;
  const capped = lineTruncated ? textLines.slice(0, maxSnapshotLines) : textLines;
  const isNewFile = Boolean(rawEntry.isUntracked || (hintAdd > 0 && hintDel === 0));
  const mode = isNewFile ? 'new-file' : 'snapshot';
  const kind = isNewFile ? 'add' : 'ctx';
  const sign = isNewFile ? '+' : ' ';
  const lines = capped.map((line, idx) => ({
    kind,
    ln: String(idx + 1),
    sign,
    text: truncateInlineDiffLine(line, maxLineChars),
  }));
  return {
    ok: true,
    mode,
    fileName: rawEntry.fileName,
    additions: isNewFile ? lines.length : 0,
    deletions: 0,
    truncated: Boolean(rawEntry.byteTruncated || lineTruncated),
    lines,
  };
}

export async function readSafeInlineDiff(rawUri, opts = {}) {
  const maxDiffLines = clampPositiveInt(opts?.maxDiffLines, INLINE_DIFF_MAX_DIFF_LINES, INLINE_DIFF_MAX_DIFF_LINES);
  const maxSnapshotLines = clampPositiveInt(
    opts?.maxSnapshotLines,
    INLINE_DIFF_MAX_SNAPSHOT_LINES,
    INLINE_DIFF_MAX_SNAPSHOT_LINES
  );
  const maxLineChars = clampPositiveInt(opts?.maxLineChars, INLINE_DIFF_MAX_LINE_CHARS, INLINE_DIFF_MAX_LINE_CHARS);
  const maxReadBytes = clampPositiveInt(opts?.maxReadBytes, INLINE_DIFF_MAX_READ_BYTES, INLINE_DIFF_MAX_READ_BYTES);
  const revParseTimeoutMs = clampPositiveInt(
    opts?.revParseTimeoutMs,
    INLINE_DIFF_REV_PARSE_TIMEOUT_MS,
    INLINE_DIFF_REV_PARSE_TIMEOUT_MS * 2
  );
  const diffTimeoutMs = clampPositiveInt(
    opts?.diffTimeoutMs,
    INLINE_DIFF_GIT_DIFF_TIMEOUT_MS,
    INLINE_DIFF_GIT_DIFF_TIMEOUT_MS * 2
  );
  const gitMaxBuffer = clampPositiveInt(opts?.gitMaxBuffer, INLINE_DIFF_GIT_MAX_BUFFER, INLINE_DIFF_GIT_MAX_BUFFER);
  const hintAdd = Number.isFinite(Number(opts?.hints?.additions)) ? Math.max(0, Math.trunc(Number(opts.hints.additions))) : 0;
  const hintDel = Number.isFinite(Number(opts?.hints?.deletions)) ? Math.max(0, Math.trunc(Number(opts.hints.deletions))) : 0;

  const resolved = resolveInlineDiffCandidatePath(rawUri);
  if (!resolved.ok) {
    return resolved;
  }

  let realPath;
  try {
    realPath = canonicalRealpathSync(resolved.candidatePath);
  } catch (err) {
    const code = err?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: false, error: 'not_found' };
    if (code === 'EACCES' || code === 'EPERM') return { ok: false, error: 'access_denied' };
    return { ok: false, error: 'read_failed' };
  }

  if (hasBlockedInlineDiffUnc(realPath)) {
    return { ok: false, error: 'blocked_unc' };
  }
  if (isSensitiveInlineDiffPath(realPath)) {
    return { ok: false, error: 'blocked_sensitive' };
  }

  let st;
  try {
    st = fs.lstatSync(realPath);
  } catch {
    return { ok: false, error: 'read_failed' };
  }
  if (!st.isFile() || st.isSymbolicLink()) {
    return { ok: false, error: 'not_a_file' };
  }

  const fileName = path.basename(realPath);
  const dir = path.dirname(realPath);

  let realRepoRoot = null;
  let realGitDir = null;
  let realCommonGitDir = null;
  let gitRelPath = '';
  let gitIndexMtimeMs = 0;
  const fastGit = findGitRootFast(dir);
  if (fastGit && fastGit.root && fastGit.gitDir && !hasBlockedInlineDiffUnc(fastGit.root)) {
    try {
      const candidateRoot = canonicalRealpathSync(fastGit.root);
      const rootStat = fs.lstatSync(candidateRoot);
      if (
        rootStat.isDirectory() &&
        !rootStat.isSymbolicLink() &&
        !hasBlockedInlineDiffUnc(candidateRoot) &&
        isPathWithinRoot(candidateRoot, realPath)
      ) {
        const relNative = path.relative(candidateRoot, realPath);
        const relPosix = relNative.split(path.sep).join('/');
        if (relPosix && !relPosix.includes('\0') && !path.isAbsolute(relNative) && !hasDotDotPathSegment(relPosix)) {
          realRepoRoot = candidateRoot;
          realGitDir = fastGit.gitDir;
          realCommonGitDir = fastGit.commonGitDir || fastGit.gitDir;
          gitRelPath = relPosix;
          gitIndexMtimeMs = fastGit.indexMtimeMs || 0;
        }
      }
    } catch {}
  }

  if (!realRepoRoot || !gitRelPath || !realGitDir) {
    return { ok: false, reason: 'outside_git_repo', error: 'outside_git_repo' };
  }

  const skipGitSubprocess = hasUnsafeGitConfig(realGitDir, realCommonGitDir);
  const wantCommitFallback = hintDel > 0 ? 1 : 0;
  const rawCacheKey = `${realPath}|${st.mtimeMs}|${st.size}|${gitIndexMtimeMs}|${skipGitSubprocess ? 1 : 0}|${wantCommitFallback}|${maxReadBytes}|${gitMaxBuffer}`;
  const projectionOpts = { maxDiffLines, maxSnapshotLines, maxLineChars, hintAdd, hintDel };

  if (!opts?.noCache) {
    const cachedRaw = getInlineDiffCached(rawCacheKey);
    if (cachedRaw) {
      return projectInlineDiffEntry(cachedRaw, projectionOpts);
    }
    const existingInFlight = inlineDiffInFlight.get(rawCacheKey);
    if (existingInFlight) {
      const sharedRaw = await existingInFlight;
      return projectInlineDiffEntry(sharedRaw, projectionOpts);
    }
  }

  const fetchRaw = () =>
    runWithInlineDiffSemaphore(async () => {
      if (!skipGitSubprocess) {
        let diffRes = await execGitInlineDiff(
          ['-C', realRepoRoot, 'diff', 'HEAD', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=2', '--', gitRelPath],
          { timeoutMs: diffTimeoutMs, maxBuffer: gitMaxBuffer }
        );
        let rawDiff = diffRes.ok || diffRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? diffRes.stdout : '';
        let bufferTruncated = diffRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';

        if (!diffRes.ok && !rawDiff.trim()) {
          diffRes = await execGitInlineDiff(
            ['-C', realRepoRoot, 'diff', '--cached', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=2', '--', gitRelPath],
            { timeoutMs: diffTimeoutMs, maxBuffer: gitMaxBuffer }
          );
          rawDiff = diffRes.ok || diffRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? diffRes.stdout : '';
          bufferTruncated = diffRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
        }

        if (!rawDiff.trim() && wantCommitFallback) {
          const logRes = await execGitInlineDiff(
            ['-C', realRepoRoot, 'log', '-n', '1', '-p', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=2', '--', gitRelPath],
            { timeoutMs: diffTimeoutMs, maxBuffer: gitMaxBuffer }
          );
          if (logRes.ok || logRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
            rawDiff = logRes.stdout || '';
            bufferTruncated = logRes.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
          }
        }

        if (rawDiff.trim()) {
          const probeParsed = parseInlineUnifiedDiff(rawDiff, { maxLines: 1, maxLineChars: 32 });
          if (probeParsed.ok === false || probeParsed.blocked) {
            return { ok: false, reason: 'blocked', error: 'blocked' };
          }
          if (probeParsed.isBinary) {
            return { ok: true, kind: 'binary', fileName };
          }
          if (probeParsed.lines.length > 0) {
            return { ok: true, kind: 'git-diff', fileName, rawDiff, bufferTruncated };
          }
        }
      }

      const buf = Buffer.alloc(maxReadBytes);
      let bytesRead = 0;
      let fileSize = st.size;
      let fd = null;
      try {
        const openFlags =
          process.platform !== 'win32' && typeof fs.constants?.O_NOFOLLOW === 'number'
            ? fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
            : 'r';
        fd = fs.openSync(realPath, openFlags);
        const fdStat = fs.fstatSync(fd);
        if (!fdStat.isFile()) {
          return { ok: false, error: 'not_a_file' };
        }
        const postStat = fs.lstatSync(realPath);
        if (postStat.isSymbolicLink() || !postStat.isFile()) {
          return { ok: false, error: 'not_a_file' };
        }
        if (process.platform !== 'win32' && (fdStat.ino !== postStat.ino || fdStat.dev !== postStat.dev)) {
          return { ok: false, error: 'read_failed' };
        }
        fileSize = fdStat.size;
        bytesRead = fs.readSync(fd, buf, 0, maxReadBytes, 0);
      } catch (err) {
        const code = err?.code;
        if (code === 'ELOOP') return { ok: false, error: 'not_a_file' };
        if (code === 'EACCES' || code === 'EPERM') return { ok: false, error: 'access_denied' };
        return { ok: false, error: 'read_failed' };
      } finally {
        if (fd !== null) {
          try { fs.closeSync(fd); } catch {}
        }
      }

      const slice = buf.subarray(0, bytesRead);
      if (slice.includes(0)) {
        return { ok: true, kind: 'binary', fileName };
      }

      let isUntracked = false;
      if (!skipGitSubprocess) {
        const statusRes = await execGitInlineDiff(
          ['-C', realRepoRoot, 'status', '--porcelain', '-uall', '--', gitRelPath],
          { timeoutMs: revParseTimeoutMs, maxBuffer: 64 * 1024 }
        );
        if (statusRes.ok && statusRes.stdout) {
          const firstLine = statusRes.stdout.replace(/^[\r\n]+/, '').split(/\r?\n/, 1)[0] || '';
          if (firstLine.startsWith('?? ')) {
            isUntracked = true;
          }
        }
      }

      const rawText = slice.toString('utf8').replace(/\r\n/g, '\n');
      const byteTruncated = bytesRead < fileSize;
      return { ok: true, kind: 'file', fileName, rawText, byteTruncated, isUntracked };
    });

  if (opts?.noCache) {
    const rawResult = await fetchRaw();
    return projectInlineDiffEntry(rawResult, projectionOpts);
  }

  const inFlightPromise = fetchRaw().then((rawResult) => {
    if (rawResult && rawResult.ok) {
      setInlineDiffCached(rawCacheKey, rawResult);
    }
    return rawResult;
  });
  inlineDiffInFlight.set(rawCacheKey, inFlightPromise);
  try {
    const rawResult = await inFlightPromise;
    return projectInlineDiffEntry(rawResult, projectionOpts);
  } finally {
    if (inlineDiffInFlight.get(rawCacheKey) === inFlightPromise) {
      inlineDiffInFlight.delete(rawCacheKey);
    }
  }
}

export function resolvePortFileCandidates() {
  const candidates = [];
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    candidates.push(path.join(appData, 'Antigravity', 'DevToolsActivePort'));
  } else if (process.platform === 'darwin') {
    candidates.push(path.join(os.homedir(), 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort'));
  } else {
    const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    candidates.push(path.join(xdg, 'Antigravity', 'DevToolsActivePort'));
  }
  return candidates;
}

const _portFileCache = new Map();
const _hostCfgEnabledCache = new Map();

function _setBoundedFileCache(map, key, val, limit = 16) {
  if (map.has(key)) map.delete(key);
  else if (map.size >= limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, val);
}

export function discoverActivePort(overridePort = null, customPortFile = null) {
  if (overridePort && Number.isInteger(Number(overridePort)) && Number(overridePort) > 0) {
    return Number(overridePort);
  }
  if (process.env.AG_CDP_PORT) {
    const p = parseInt(process.env.AG_CDP_PORT, 10);
    if (Number.isInteger(p) && p > 0 && p <= 65535) return p;
  }
  const files = customPortFile ? [customPortFile] : resolvePortFileCandidates();
  for (const file of files) {
    const key = path.resolve(file);
    try {
      let st;
      try {
        st = fs.statSync(file);
      } catch {
        _portFileCache.delete(key);
        continue;
      }
      if (!st.isFile()) {
        _portFileCache.delete(key);
        continue;
      }
      const sig = `${st.mtimeMs}:${st.size}:${st.ctimeMs}`;
      const cached = _portFileCache.get(key);
      if (cached && cached.sig === sig) {
        if (cached.port) return cached.port;
        continue;
      }
      if (st.size > 2048) {
        _setBoundedFileCache(_portFileCache, key, { sig, port: null });
        continue;
      }
      const text = fs.readFileSync(file, 'utf8');
      if (text.length > 2048) {
        _setBoundedFileCache(_portFileCache, key, { sig, port: null });
        continue;
      }
      const port = parseInt(text.split(/\r?\n/)[0].trim(), 10);
      const validPort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
      _setBoundedFileCache(_portFileCache, key, { sig, port: validPort });
      if (validPort) return validPort;
    } catch {
      _portFileCache.delete(key);
    }
  }
  return null;
}

export function isEligibleTarget(target) {
  return defaultCdp.isEligibleTarget(target);
}

export function isPluginEnabledInHostConfig(customConfigPath = null) {
  const cfgPath = customConfigPath || path.join(os.homedir(), '.gemini', 'config', 'config.json');
  const key = path.resolve(cfgPath);
  try {
    let st;
    try {
      st = fs.statSync(cfgPath);
    } catch {
      _hostCfgEnabledCache.delete(key);
      return true;
    }
    if (!st.isFile()) {
      _hostCfgEnabledCache.delete(key);
      return true;
    }
    const sig = `${st.mtimeMs}:${st.size}:${st.ctimeMs}`;
    const cached = _hostCfgEnabledCache.get(key);
    if (cached && cached.sig === sig) {
      return cached.enabled;
    }
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
    const plugins = raw && typeof raw.plugins === 'object' && raw.plugins !== null ? raw.plugins : null;
    let enabled = true;
    if (plugins && plugins['agy-slate'] !== undefined) {
      if (plugins['agy-slate']?.enabled === false) enabled = false;
    } else if (plugins && plugins['obsidian-prism'] !== undefined) {
      if (plugins['obsidian-prism']?.enabled === false) enabled = false;
    } else if (plugins?.['antigravity-prism']?.enabled === false) {
      enabled = false;
    }
    _setBoundedFileCache(_hostCfgEnabledCache, key, { sig, enabled });
    return enabled;
  } catch {
    _hostCfgEnabledCache.delete(key);
    return true;
  }
}

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function isAutomatedTestRuntime() {
  if (process.env.NODE_ENV === 'test') return true;
  if (process.env.NODE_TEST_CONTEXT) return true;
  return Array.isArray(process.execArgv) && process.execArgv.some((a) => a === '--test' || a.startsWith('--test-'));
}

function queryProcessCommandLineSync(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return null;
  try {
    if (process.platform === 'linux') {
      const raw = fs.readFileSync(`/proc/${n}/cmdline`);
      if (!raw || raw.length === 0) return '';
      return raw.toString('utf8').replace(/\0+/g, ' ').trim();
    }
    if (process.platform === 'win32') {
      const psScript = `(Get-CimInstance Win32_Process -Filter 'ProcessId = ${n}' -ErrorAction SilentlyContinue).CommandLine`;
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psScript],
        { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }
      );
      return String(out || '').trim();
    }
    const out = execFileSync('ps', ['-p', String(n), '-o', 'command='], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return String(out || '').trim();
  } catch {
    return null;
  }
}

export function isObsidianPrismDaemonCommandLine(commandLine) {
  const cmd = String(commandLine || '').replace(/\\/g, '/').trim().toLowerCase();
  if (!cmd) return false;
  if (/--type=/.test(cmd)) return false;
  const hasPrismBrand = /(?:agy-slate|obsidian-prism|antigravity-prism|agy-claude-style)/.test(cmd);
  const hasDaemonScript = /(?:sidecars\/daemon\/main\.mjs|\/daemon\/main\.mjs|\/watch\.js)\b/.test(cmd);
  if (hasPrismBrand && hasDaemonScript) return true;
  const hasRelativeMain = /(?:^|[\s"'=])main\.mjs(?:$|[\s"'])/.test(cmd);
  if (
    hasRelativeMain &&
    /(?:^|\s|\/)(?:node|nodejs)(?:\.exe)?(?:\s|"|'|$)|sidecar_sdk\/register_loader\.js\b/.test(cmd)
  ) {
    return true;
  }
  return false;
}

export class PrismDaemon {
  constructor({
    rootDir = DEFAULT_ROOT_DIR,
    gitRepoDir = null,
    bundleCachePath = undefined,
    usageCachePath = undefined,
    freezeLogPath = undefined,
    overridePort = null,
    portFile = null,
    pollIntervalMs = 3000,
    enabledCheck = () => isPluginEnabledInHostConfig(),
    metricsProvider = null,
    omniExecHooks = null,
    relaunchHooks = null,
    daemonPidVerifier = null,
    noPortRelaunchThresholdMs = 8000,
    shortcutCheckIntervalMs = 300000,
    shortcutBackoffIntervalMs = 45 * 60 * 1000,
    listPagesFallbackIntervalMs = 12000,
    forceReplace = false,
    silent = false,
  } = {}) {
    this.rootDir = path.resolve(rootDir);
    this.forceReplace = Boolean(forceReplace || process.argv.includes('--force-replace'));
    this.gitRepoDir = gitRepoDir ? path.resolve(gitRepoDir) : null;
    this._bundleCachePathOpt = bundleCachePath;
    this.overridePort = overridePort;
    this.portFile = portFile;
    this.pollIntervalMs = Math.max(200, Number(pollIntervalMs) || 3000);
    this.enabledCheck = enabledCheck;
    this.silent = Boolean(silent);
    this.cdp = require(path.join(this.rootDir, 'cdp.js'));
    this._loadedCdpVerifier = typeof this.cdp?.isExpectedDaemonProcess === 'function' ? this.cdp.isExpectedDaemonProcess : null;
    this._daemonPidVerifier = typeof daemonPidVerifier === 'function' ? daemonPidVerifier : null;
    this._cdpFileSig = this._readCdpFileSig();
    this._selfConfigWriteUntil = 0;
    this._configSeq = 0;
    this._broadcastRunning = false;
    this._broadcastPending = false;
    this._broadcastWaiters = [];
    this.sessions = new Map();
    this.ignoredTargets = new Map();
    this.browserSession = null;
    this.browserPort = null;
    this._browserDiscoverySubscribed = false;
    this._lastListPagesAt = 0;
    this._forceListPagesNextTick = false;
    const fallbackListMs = Number(listPagesFallbackIntervalMs);
    this._listPagesFallbackIntervalMs = Number.isFinite(fallbackListMs) ? Math.max(100, fallbackListMs) : 12000;
    this._discoverTimer = null;
    this._reloadTimer = null;
    this._bundleCacheFlushTimer = null;
    this._managedTimers = new Set();
    this._pendingTick = false;
    this.running = false;
    this.busy = false;
    this.timer = null;
    this._standbyTimer = null;
    this.fsw = null;
    this.injectExpr = '';
    this.codeHash = '';
    this.omniExpr = '';
    this.omniHash = '';
    this._omniHashSource = '';
    this.inlineDiffExpr = '';
    this.inlineDiffCodeHash = '';
    this._inlineDiffHashSource = '';
    this.settingsExpr = '';
    this.settingsHash = '';
    this.mdReaderExpr = '';
    this.mdReaderHash = '';
    this.chatExecVizExpr = '';
    this.chatExecVizHash = '';
    this.memoryPanelExpr = '';
    this.memoryPanelHash = '';
    this.mascotExpr = '';
    this.mascotCodeHash = '';
    this._mascotHashSource = '';
    this.homeStudioExpr = '';
    this.homeStudioCodeHash = '';
    this._homeStudioHashSource = '';
    this.ownerToken = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    this.pidFile = path.join(this.rootDir, '.daemon.pid');
    this.logFile = path.join(this.rootDir, 'daemon.log');
    this._logBytes = -1;
    this._ownerFileCache = null;
    this._lazyStore = null;
    this._lazyUsage = null;
    this._lazyLsClient = null;
    this._backendSummariesCache = null;
    this._backendSummariesAt = 0;
    this._localAppConvCache = null;
    this._usageCachePathOpt = usageCachePath;
    this._usageCacheFile = resolveUsageCachePath(usageCachePath);
    this.freezeLogFile = typeof freezeLogPath === 'string' && freezeLogPath.trim()
      ? path.resolve(freezeLogPath.trim())
      : path.join(this.rootDir, 'telemetry', 'freezes.jsonl');
    this._freezeWriteChain = Promise.resolve();
    this._usageDiskCache = null;
    this._usageCacheDirty = false;
    this._usageCacheTimer = null;
    this._lastTelemetryActivityAt = 0;
    this._telemetryInFlight = 0;
    this._customMetricsProvider = metricsProvider;
    this.omniServer = null;
    this._omniServerPromise = null;
    this._omniExecHooks = omniExecHooks;
    this._relaunchHooks = relaunchHooks;
    this.noPortRelaunchThresholdMs = Math.max(50, Number(noPortRelaunchThresholdMs) || 8000);
    this.shortcutCheckIntervalMs = Math.max(1000, Number(shortcutCheckIntervalMs) || 300000);
    const backoffMs = Number(shortcutBackoffIntervalMs);
    this._shortcutBackoffIntervalMs = Math.max(
      this.shortcutCheckIntervalMs,
      Number.isFinite(backoffMs) && backoffMs > 0 ? backoffMs : 45 * 60 * 1000
    );
    this._shortcutAllClean = false;
    this._hasActiveCdpPort = false;
    this._noPortSinceMs = 0;
    this._promptInFlight = false;
    this._lastShortcutCheckAt = 0;
    this._lastObservedHostPid = 0;
    this._lastNoCdpDetectAt = 0;
    this._noCdpPromptedPid = 0;
    this._lastActiveCdpPort = null;
    this._prevAttachedCount = 0;
    this._disconnectedAllSessions = false;
    this._autoUpdater = createAutoUpdater({
      rootDir: this.rootDir,
      getAutoUpdateEnabled: () => this._isAutoUpdateEnabled(),
      log: (m) => this.log(m),
    });
  }

  log(msg) {
    if (!this.silent) {
      try {
        if (this._logBytes < 0) {
          try {
            this._logBytes = fs.statSync(this.logFile).size;
          } catch {
            this._logBytes = 0;
          }
        }
        if (this._logBytes > 512 * 1024) {
          fs.writeFileSync(this.logFile, '', { encoding: 'utf8', mode: 0o600 });
          this._logBytes = 0;
        }
        const line = `[${new Date().toISOString()}] ${sanitizeSecretText(msg)}\n`;
        fs.appendFileSync(this.logFile, line, { encoding: 'utf8', mode: 0o600 });
        this._logBytes += Buffer.byteLength(line, 'utf8');
      } catch {}
    }
  }

  _hasStructuredExprHash() {
    return typeof this.cdp?.getExpressionCodeHash === 'function';
  }

  _resolveExprHash(expr) {
    const str = typeof expr === 'string' ? expr : '';
    if (!str) return '';
    if (typeof this.cdp?.getExpressionCodeHash === 'function') {
      const h = this.cdp.getExpressionCodeHash(str);
      if (typeof h === 'string' && h) return h;
    }
    if (typeof this.cdp?.computeHash === 'function') {
      const h = this.cdp.computeHash(str);
      if (typeof h === 'string' && h) return h;
    }
    return crypto.createHash('sha256').update(str).digest('hex').slice(0, 16);
  }

  _readCdpFileSig() {
    try {
      const st = fs.statSync(path.join(this.rootDir, 'cdp.js'));
      return `${st.mtimeMs}:${st.size}`;
    } catch {
      return '';
    }
  }

  _isGitSourceDir(dirPath) {
    if (!dirPath) return false;
    try {
      const resolved = path.resolve(dirPath);
      if (this.gitRepoDir && resolved.toLowerCase() === this.gitRepoDir.toLowerCase()) {
        return true;
      }
      if (fs.existsSync(path.join(resolved, '.git'))) {
        return true;
      }
    } catch {}
    return false;
  }

  _isWritableCacheDir(dirPath) {
    if (!dirPath) return false;
    try {
      const st = fs.lstatSync(dirPath);
      if (st.isSymbolicLink() || !st.isDirectory()) return false;
      fs.accessSync(dirPath, fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  }

  resolveBundleCachePath() {
    if (this._bundleCachePathOpt === false || this._bundleCachePathOpt === null) {
      return null;
    }
    if (typeof this._bundleCachePathOpt === 'string') {
      const trimmed = this._bundleCachePathOpt.trim();
      return trimmed ? path.resolve(trimmed) : null;
    }
    const envRaw = process.env.AG_PRISM_BUNDLE_CACHE_PATH;
    if (typeof envRaw === 'string' && envRaw.trim()) {
      const trimmed = envRaw.trim();
      if (/^(?:0|off|false|none)$/i.test(trimmed)) return null;
      return path.resolve(trimmed);
    }
    const cacheFileName =
      typeof this.cdp?.BUNDLE_CACHE_FILENAME === 'string' && this.cdp.BUNDLE_CACHE_FILENAME
        ? this.cdp.BUNDLE_CACHE_FILENAME
        : '.bundle-cache.json';

    if (!this._isGitSourceDir(this.rootDir) && this._isWritableCacheDir(this.rootDir)) {
      return path.join(this.rootDir, cacheFileName);
    }
    if (isAutomatedTestRuntime()) {
      return null;
    }
    try {
      const stateDir = this.resolveTelemetryDataDir();
      if (stateDir && this._isWritableCacheDir(stateDir)) {
        return path.join(stateDir, cacheFileName);
      }
    } catch {}
    return null;
  }

  _scheduleBundleCacheFlush() {
    if (this._bundleCacheFlushTimer) {
      clearTimeout(this._bundleCacheFlushTimer);
      this._bundleCacheFlushTimer = null;
    }
    this._bundleCacheFlushTimer = setTimeout(() => {
      this._bundleCacheFlushTimer = null;
      if (!this.running) return;
      try {
        this.cdp?.flushPendingBundleCache?.();
      } catch {}
    }, 350);
    if (this._bundleCacheFlushTimer && typeof this._bundleCacheFlushTimer.unref === 'function') {
      this._bundleCacheFlushTimer.unref();
    }
  }

  _getChannelCacheOpts(deferCacheWrite = true) {
    const cachePath = this.resolveBundleCachePath();
    if (!cachePath) return null;
    return deferCacheWrite ? { cachePath, deferCacheWrite: true } : { cachePath };
  }

  _getBundleCacheOpts(deferCacheWrite = true) {
    return this._getChannelCacheOpts(deferCacheWrite);
  }

  rebuildBundle({ forceReloadCdp = false, deferDiskCacheWrite = false } = {}) {
    const cdpPath = path.join(this.rootDir, 'cdp.js');
    const nextSig = this._readCdpFileSig();
    if (forceReloadCdp || !this.cdp || (nextSig && nextSig !== this._cdpFileSig)) {
      if (this._bundleCacheFlushTimer) {
        clearTimeout(this._bundleCacheFlushTimer);
        this._bundleCacheFlushTimer = null;
      }
      try {
        delete require.cache[require.resolve(cdpPath)];
      } catch {}
      this.cdp = require(cdpPath);
      this._loadedCdpVerifier = typeof this.cdp?.isExpectedDaemonProcess === 'function' ? this.cdp.isExpectedDaemonProcess : null;
      this._cdpFileSig = nextSig;
    }
    const hasReadConfig = typeof this.cdp.readConfig === 'function';
    const cfg = hasReadConfig ? this.cdp.readConfig() : null;
    const bundleCachePath = this.resolveBundleCachePath();
    const canBatchFlush = Boolean(bundleCachePath && typeof this.cdp.flushPendingBundleCache === 'function');
    const useDeferWrite = Boolean(deferDiskCacheWrite || canBatchFlush);
    const cacheOpts = bundleCachePath
      ? useDeferWrite
        ? { cachePath: bundleCachePath, deferCacheWrite: true }
        : { cachePath: bundleCachePath }
      : null;

    this.injectExpr = cacheOpts
      ? this.cdp.buildInjectExpression(cfg || undefined, cacheOpts)
      : this.cdp.buildInjectExpression(cfg || undefined);
    this.codeHash = this._hasStructuredExprHash() ? this._resolveExprHash(this.injectExpr) : '';

    const shouldBuildOmni =
      typeof this.cdp.buildOmniClientExpression === 'function' &&
      this._isOmniEnabled(cfg);
    if (shouldBuildOmni) {
      const meta = this.omniServer && this.omniServer.running ? this.omniServer.getServerInfo() : null;
      this._setOmniExpr(
        cacheOpts
          ? this.cdp.buildOmniClientExpression(meta, null, cacheOpts)
          : this.cdp.buildOmniClientExpression(meta)
      );
    } else {
      this._setOmniExpr('');
    }

    this._buildInlineDiffExprForConfig(cfg, cacheOpts);
    this.settingsExpr = '';
    this.settingsHash = '';
    const hadMdReader = Boolean(this.mdReaderExpr);
    this.mdReaderExpr = '';
    this.mdReaderHash = '';
    if (hadMdReader) {
      this._ensureMdReaderExpr(cacheOpts);
    }
    this.chatExecVizExpr = '';
    this.chatExecVizHash = '';
    this._ensureChatExecVizExpr(cfg, cacheOpts);
    this.memoryPanelExpr = '';
    this.memoryPanelHash = '';
    this._ensureMemoryPanelExpr(cfg, cacheOpts);
    this._buildMascotExprForConfig(cfg, cacheOpts);
    this.homeStudioExpr = '';
    this.homeStudioCodeHash = '';
    this._homeStudioHashSource = '';

    if (bundleCachePath) {
      if (deferDiskCacheWrite) {
        this._scheduleBundleCacheFlush();
      } else if (canBatchFlush) {
        try {
          this.cdp.flushPendingBundleCache();
        } catch {}
      }
    }
    return this.injectExpr;
  }

  _redactSensitiveText(text) {
    const base =
      typeof this.cdp?.redactSensitiveUrl === 'function'
        ? this.cdp.redactSensitiveUrl(text)
        : String(text || '');
    return sanitizeSecretText(base);
  }

  _formatSafeTargetLogLabel(targetOrEntry) {
    const id = String(
      targetOrEntry?.pageId || targetOrEntry?.id || targetOrEntry?.targetId || 'unknown'
    ).slice(0, 16);
    const rawUrl = String(targetOrEntry?.url || '');
    let route = 'home';
    if (/\/c\/[0-9a-f-]+/i.test(rawUrl) || /[?&#]c=/i.test(rawUrl) || /\/c(?:\/|$)/i.test(rawUrl)) {
      route = '/c/';
    } else if (/^(?:devtools|chrome-extension|chrome):/i.test(rawUrl)) {
      route = rawUrl.split(':')[0].toLowerCase();
    }
    return `page:${id} (${route})`;
  }

  // ── Channel 2: Omni Viewer ─────────────────────────────────────────────────
  _hasOmniClientFile() {
    try {
      return fs.existsSync(path.join(this.rootDir, 'vendor', 'omni-viewer', 'omni-client.js'));
    } catch {
      return false;
    }
  }

  _isOmniEnabled(cfgOverride = null) {
    try {
      const cfg = cfgOverride || this.cdp?.readConfig?.();
      if (cfg?.omniModule === 'off' || cfg?.omniModule === false) return false;
      if (cfg?.omniViewer === 'off' || cfg?.omniViewer === false) return false;
      return true;
    } catch {
      return true;
    }
  }

  _setOmniExpr(expr) {
    const next = typeof expr === 'string' ? expr : '';
    this.omniExpr = next;
    this._omniHashSource = next;
    this.omniHash = next ? crypto.createHash('sha256').update(next).digest('hex').slice(0, 16) : '';
    return next;
  }

  _getOmniExprHash(expr = this.omniExpr) {
    const str = typeof expr === 'string' ? expr : '';
    if (!str) return '';
    if (str === this._omniHashSource && this.omniHash) {
      return this.omniHash;
    }
    const hash = crypto.createHash('sha256').update(str).digest('hex').slice(0, 16);
    if (str === this.omniExpr) {
      this._omniHashSource = str;
      this.omniHash = hash;
    }
    return hash;
  }

  _buildOmniCleanupExpression() {
    return "(() => { try { if (document.documentElement) document.documentElement.setAttribute('data-ag-prism-omni', 'off'); window.__agPrismOmni?.destroy?.(); delete window.__agPrismOmni; delete window.__agPrismOmniServerMeta; } catch {} return { ok: true, status: 'off' }; })()";
  }

  async ensureOmniServer() {
    if (this.omniServer && this.omniServer.running) return this.omniServer;
    if (this._omniServerPromise) return this._omniServerPromise;
    this._omniServerPromise = (async () => {
      const srv = new OmniServer({
        rootDir: this.rootDir,
        execHooks: this._omniExecHooks,
      });
      await srv.start();
      this.omniServer = srv;
      if (typeof this.cdp.buildOmniClientExpression === 'function') {
        const opts = this._getChannelCacheOpts(true);
        this._setOmniExpr(
          opts
            ? this.cdp.buildOmniClientExpression(srv.getServerInfo(), null, opts)
            : this.cdp.buildOmniClientExpression(srv.getServerInfo())
        );
        if (opts && this.running) {
          this._scheduleBundleCacheFlush();
        }
      }
      return srv;
    })();
    try {
      return await this._omniServerPromise;
    } finally {
      this._omniServerPromise = null;
    }
  }

  // ── Channel 6: Inline Diff ─────────────────────────────────────────────────
  _hasInlineDiffClientFile() {
    try {
      return fs.existsSync(path.join(this.rootDir, 'vendor', 'inline-diff', 'inline-diff-client.js'));
    } catch {
      return false;
    }
  }

  _isInlineDiffEnabled(cfgOverride = null) {
    try {
      const cfg = cfgOverride || this.cdp?.readConfig?.();
      return cfg?.inlineDiff !== 'off' && cfg?.inlineDiff !== false;
    } catch {
      return true;
    }
  }

  _setInlineDiffExpr(expr) {
    const next = typeof expr === 'string' ? expr : '';
    this.inlineDiffExpr = next;
    this._inlineDiffHashSource = next;
    this.inlineDiffCodeHash = this._resolveExprHash(next);
    return next;
  }

  _buildInlineDiffExprForConfig(cfgOverride = null, cacheOpts = undefined) {
    const cfg = cfgOverride || (typeof this.cdp?.readConfig === 'function' ? this.cdp.readConfig() : null);
    if (typeof this.cdp?.buildInlineDiffInjectExpression !== 'function' || !this._isInlineDiffEnabled(cfg)) {
      return this._setInlineDiffExpr('');
    }
    const opts = cacheOpts !== undefined ? cacheOpts : this._getChannelCacheOpts(true);
    const expr = opts
      ? this.cdp.buildInlineDiffInjectExpression(cfg, opts)
      : this.cdp.buildInlineDiffInjectExpression(cfg);
    if (cacheOpts === undefined && opts && this.running) {
      this._scheduleBundleCacheFlush();
    }
    return this._setInlineDiffExpr(expr);
  }

  _getInlineDiffExprHash(expr = this.inlineDiffExpr) {
    const str = typeof expr === 'string' ? expr : '';
    if (!str) return '';
    if (str === this._inlineDiffHashSource && this.inlineDiffCodeHash) {
      return this.inlineDiffCodeHash;
    }
    const hash = this._resolveExprHash(str);
    if (str === this.inlineDiffExpr) {
      this._inlineDiffHashSource = str;
      this.inlineDiffCodeHash = hash;
    }
    return hash;
  }

  _getInlineDiffCleanupExpression() {
    return (
      this.cdp?.INLINE_DIFF_REMOVE_EXPRESSION ||
      "(() => { try { window.__agPrismInlineDiff?.destroy?.(); } catch {} try { document.getElementById('ag-prism-inline-diff-css')?.remove(); } catch {} try { document.querySelectorAll('.ag-cs-inline-diff-box, .ag-cs-diff-ctx-menu').forEach((n) => n.remove()); } catch {} try { delete window.__agPrismInlineDiff; } catch {} try { delete globalThis.__agPrismInlineDiff; } catch {} try { delete window.__agPrismInlineDiffFactory; } catch {} try { delete globalThis.__agPrismInlineDiffFactory; } catch {} try { delete window.__agPrismInlineDiffResolve; } catch {} return { ok: true, status: 'off' }; })()"
    );
  }

  async _ensureInlineDiffBinding(entry, timeoutMs = 2600, force = false) {
    if (!entry || entry.session.closed) return false;
    if (!force && entry.inlineDiffBindingAdded) return true;
    const bindingName = this.cdp?.INLINE_DIFF_BINDING || INLINE_DIFF_BINDING;
    const ok = await entry.session
      .send('Runtime.addBinding', { name: bindingName }, timeoutMs)
      .then(() => true)
      .catch(() => false);
    if (ok) entry.inlineDiffBindingAdded = true;
    return ok;
  }

  async _removeInlineDiffBinding(entry, timeoutMs = 2000) {
    if (!entry || entry.session.closed) return;
    const bindingName = this.cdp?.INLINE_DIFF_BINDING || INLINE_DIFF_BINDING;
    await entry.session
      .send('Runtime.removeBinding', { name: bindingName }, timeoutMs)
      .catch(() => {});
    entry.inlineDiffBindingAdded = false;
  }

  async _recordInlineDiffEvalOutcome(entry, evalRes, inlineDiffHash) {
    const isSkipped = Boolean(
      evalRes && typeof evalRes.status === 'string' && evalRes.status.startsWith('skipped-')
    );
    if (evalRes && evalRes.ok) {
      entry.inlineDiffMounted = true;
      entry.inlineDiffSkipped = false;
      entry.lastInlineDiffHash = inlineDiffHash;
    } else if (isSkipped) {
      entry.inlineDiffMounted = false;
      entry.inlineDiffSkipped = true;
      entry.lastInlineDiffHash = inlineDiffHash;
      if (evalRes.status === 'skipped-non-host') {
        await this._removeInlineDiffBinding(entry);
      }
    } else {
      entry.inlineDiffMounted = false;
      entry.inlineDiffSkipped = false;
      entry.lastInlineDiffHash = '';
    }
  }

  // ── Channel 9: Settings Panel (on-demand) ──────────────────────────────────
  _ensureSettingsExpr(cacheOpts = undefined) {
    if (this.settingsExpr) return this.settingsExpr;
    if (typeof this.cdp?.buildSettingsChannelExpression !== 'function') return '';
    const opts = cacheOpts !== undefined ? cacheOpts : this._getChannelCacheOpts(true);
    const expr = opts
      ? this.cdp.buildSettingsChannelExpression(null, opts)
      : this.cdp.buildSettingsChannelExpression();
    if (cacheOpts === undefined && opts && this.running) {
      this._scheduleBundleCacheFlush();
    }
    this.settingsExpr = typeof expr === 'string' ? expr : '';
    this.settingsHash = this.settingsExpr ? this._resolveExprHash(this.settingsExpr) : '';
    return this.settingsExpr;
  }

  async _deliverSettingsChannelToEntry(entry, executionContextId = null) {
    if (!entry || entry.session.closed) return false;
    if (entry._settingsChannelInFlight) return false;
    const expr = this._ensureSettingsExpr();
    if (!expr) return false;
    entry._settingsChannelInFlight = true;
    try {
      const evalParams = { expression: expr, returnByValue: true };
      if (typeof executionContextId === 'number' && executionContextId > 0) {
        evalParams.contextId = executionContextId;
      }
      const res = await entry.session.send('Runtime.evaluate', evalParams, 5000).catch(() => null);
      if (res && res.result && res.result.value && res.result.value.ok) {
        entry.settingsChannelDelivered = true;
        return true;
      }
      return false;
    } finally {
      entry._settingsChannelInFlight = false;
    }
  }

  // ── Channel 13: Markdown Reader & Image Lightbox (on-demand) ───────────────
  _ensureMdReaderExpr(cacheOpts = undefined) {
    if (this.mdReaderExpr) return this.mdReaderExpr;
    if (typeof this.cdp?.buildMdReaderChannelExpression !== 'function') {
      this.mdReaderExpr = '';
      this.mdReaderHash = '';
      return '';
    }
    const opts = cacheOpts !== undefined ? cacheOpts : this._getBundleCacheOpts();
    const expr = this.cdp.buildMdReaderChannelExpression(null, opts);
    if (cacheOpts === undefined && opts && this.running) {
      this._scheduleBundleCacheFlush();
    }
    const next = typeof expr === 'string' ? expr : '';
    this.mdReaderExpr = next;
    this.mdReaderHash = next ? this._resolveExprHash(next) : '';
    return this.mdReaderExpr;
  }

  _getMdReaderCleanupExpression() {
    return (
      this.cdp?.MD_READER_REMOVE_EXPRESSION ||
      "(() => { try { (window.__agPrism || window.__agClaudeStyle)?.detachMdReader?.(); } catch {} try { document.getElementById?.('ag-prism-md-reader-css')?.remove?.(); } catch {} try { document.getElementById?.('ag-prism-img-lightbox')?.remove?.(); } catch {} try { document.getElementById?.('ag-prism-md-modal')?.remove?.(); } catch {} try { document.documentElement?.removeAttribute?.('data-ag-lb-open'); } catch {} try { delete window.__agPrismMdReader; delete globalThis.__agPrismMdReader; delete window.__agPrismMdReaderHash; } catch {} return { ok: true, status: 'off' }; })()"
    );
  }

  _resetMdReaderEntryState(entry) {
    if (!entry) return;
    entry.mdReaderHash = '';
    entry.mdReaderInFlight = false;
  }

  async _deliverMdReaderChannelToEntry(entry, executionContextId = null) {
    if (!entry || entry.session.closed) return false;
    if (entry.mdReaderInFlight) return false;
    const expr = this._ensureMdReaderExpr();
    if (!expr) return false;
    const hash = this.mdReaderHash || this._resolveExprHash(expr);
    if (hash && !this.mdReaderHash) {
      this.mdReaderHash = hash;
    }
    const resolvedCtxId =
      typeof executionContextId === 'number' && executionContextId > 0
        ? executionContextId
        : this._findCurrentMainDefaultContextId(entry);
    entry.mdReaderInFlight = true;
    try {
      if (hash && entry.mdReaderHash === hash) {
        const probeParams = {
          expression: `(() => { const ok = Boolean((globalThis.__agPrismMdReader || window.__agPrismMdReader) && window.__agPrismMdReaderHash === ${serializeJsonForEval(hash)} && document.getElementById('ag-prism-md-reader-css')); if (ok) { try { (window.__agPrism || window.__agClaudeStyle)?.hydrateMdReader?.(); } catch {} } return ok; })()`,
          returnByValue: true,
        };
        if (typeof resolvedCtxId === 'number' && resolvedCtxId > 0) {
          probeParams.contextId = resolvedCtxId;
        }
        const probeRes = await entry.session.send('Runtime.evaluate', probeParams, 2000).catch(() => null);
        if (probeRes?.result?.value === true) {
          return true;
        }
      }
      const evalParams = { expression: expr, returnByValue: true };
      if (typeof resolvedCtxId === 'number' && resolvedCtxId > 0) {
        evalParams.contextId = resolvedCtxId;
      }
      const res = await entry.session.send('Runtime.evaluate', evalParams, 5000).catch(() => null);
      if (res && res.result && res.result.value && res.result.value.ok) {
        entry.mdReaderHash = res.result.value.codeHash || hash;
        return true;
      }
      return false;
    } finally {
      entry.mdReaderInFlight = false;
    }
  }

  // ── Channel 14: Chat Execution Visualizer (auto-delivered) ────────────────
  _hasChatExecVizFile() {
    try {
      return fs.existsSync(path.join(this.rootDir, 'chat-exec-viz.js'));
    } catch {
      return false;
    }
  }

  _hasChatExecVizCssFile() {
    try {
      return fs.existsSync(path.join(this.rootDir, 'lib', 'chat-exec-viz.css'));
    } catch {
      return false;
    }
  }

  _isChatExecVizEnabled(cfgOverride = null) {
    try {
      const cfg = cfgOverride || this.cdp?.readConfig?.();
      return cfg?.execVizModule !== 'off' && cfg?.execVizModule !== false;
    } catch {
      return true;
    }
  }

  _ensureChatExecVizExpr(cfgOverride = null, cacheOpts = undefined) {
    const cfg = cfgOverride || (typeof this.cdp?.readConfig === 'function' ? this.cdp.readConfig() : null);
    if (
      typeof this.cdp?.buildChatExecVizChannelExpression !== 'function' ||
      !this._hasChatExecVizFile() ||
      !this._isChatExecVizEnabled(cfg)
    ) {
      this.chatExecVizExpr = '';
      this.chatExecVizHash = '';
      return '';
    }
    if (this.chatExecVizExpr && this.chatExecVizHash) {
      return this.chatExecVizExpr;
    }
    const opts = cacheOpts !== undefined ? cacheOpts : this._getChannelCacheOpts(true);
    const expr = opts
      ? this.cdp.buildChatExecVizChannelExpression(cfg, opts)
      : this.cdp.buildChatExecVizChannelExpression(cfg);
    if (cacheOpts === undefined && opts && this.running) {
      this._scheduleBundleCacheFlush();
    }
    const next = typeof expr === 'string' ? expr : '';
    this.chatExecVizExpr = next;
    this.chatExecVizHash = next ? this._resolveExprHash(next) : '';
    return this.chatExecVizExpr;
  }

  _getChatExecVizCleanupExpression() {
    return (
      this.cdp?.CHAT_EXEC_VIZ_REMOVE_EXPRESSION ||
      "(() => { try { (window.__agPrismExecViz || globalThis.__agPrismExecViz)?.destroy?.(); } catch {} try { document.getElementById?.('ag-prism-exec-viz-css')?.remove?.(); } catch {} try { document.querySelectorAll?.('.ag-viz-wf-host, .ag-viz-graph-host, .ag-viz-mem-host')?.forEach?.((n) => n.remove?.()); } catch {} try { document.querySelectorAll?.('[data-ag-cs-live-spin], [data-ag-cs-qcard], [data-ag-mem-card], [data-ag-mem-project]')?.forEach?.((el) => { el.removeAttribute?.('data-ag-cs-live-spin'); el.removeAttribute?.('data-ag-cs-qcard'); el.removeAttribute?.('data-ag-mem-card'); el.removeAttribute?.('data-ag-mem-project'); }); } catch {} try { delete window.__agPrismExecViz; delete globalThis.__agPrismExecViz; delete window.__agPrismExecVizHash; delete globalThis.__agPrismExecVizHash; } catch {} return { ok: true, status: 'off' }; })()"
    );
  }

  async _resetChatExecVizEntryState(entry, session = entry?.session) {
    if (!entry) return;
    if (entry.chatExecVizScriptId && session && !session.closed) {
      await session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.chatExecVizScriptId })
        .catch(() => {});
    }
    entry.chatExecVizScriptId = null;
    entry.chatExecVizHash = '';
    entry.chatExecVizScriptHash = '';
    entry.chatExecVizInFlight = false;
  }

  async _deliverChatExecVizToEntry(
    entry,
    cfgOverride = null,
    { forceReplaceScript = false, forceEval = false, runCleanup = false, executionContextId = null, evalTimeoutMs = 4500 } = {}
  ) {
    if (!entry || entry.session.closed) return false;
    if (entry.chatExecVizInFlight) return false;
    const cfg = cfgOverride || (typeof this.cdp?.readConfig === 'function' ? this.cdp.readConfig() : null);
    const enabled = this._isChatExecVizEnabled(cfg) && this._hasChatExecVizFile();
    entry.chatExecVizInFlight = true;
    try {
      if (!enabled) {
        if (entry.chatExecVizScriptId) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.chatExecVizScriptId })
            .catch(() => {});
          entry.chatExecVizScriptId = null;
        }
        entry.chatExecVizScriptHash = '';
        if ((runCleanup || entry.chatExecVizHash) && !entry.session.closed) {
          await entry.session.evaluate(this._getChatExecVizCleanupExpression(), false, 3500).catch(() => null);
        }
        entry.chatExecVizHash = '';
        return false;
      }
      const expr = this._ensureChatExecVizExpr(cfg);
      if (!expr) return false;
      const hash = this.chatExecVizHash || this._resolveExprHash(expr);
      if (hash && !this.chatExecVizHash) {
        this.chatExecVizHash = hash;
      }
      if (forceReplaceScript || !entry.chatExecVizScriptId || entry.chatExecVizScriptHash !== hash) {
        if (entry.chatExecVizScriptId) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.chatExecVizScriptId })
            .catch(() => {});
          entry.chatExecVizScriptId = null;
        }
        const addRes = await entry.session
          .send('Page.addScriptToEvaluateOnNewDocument', { source: expr })
          .catch(() => null);
        if (addRes && addRes.identifier) {
          entry.chatExecVizScriptId = addRes.identifier;
          entry.chatExecVizScriptHash = hash;
        } else {
          entry.chatExecVizScriptHash = '';
        }
      }
      const resolvedCtxId =
        typeof executionContextId === 'number' && executionContextId > 0
          ? executionContextId
          : this._findCurrentMainDefaultContextId(entry);
      const hasCssFile = this._hasChatExecVizCssFile();
      if (!forceEval && hash && entry.chatExecVizHash === hash) {
        const probeParams = {
          expression: `(() => Boolean((globalThis.__agPrismExecViz || window.__agPrismExecViz) && (window.__agPrismExecVizHash === ${serializeJsonForEval(hash)} || globalThis.__agPrismExecVizHash === ${serializeJsonForEval(hash)}) && (${hasCssFile ? "Boolean(document.getElementById('ag-prism-exec-viz-css'))" : 'true'})))()`,
          returnByValue: true,
        };
        if (typeof resolvedCtxId === 'number' && resolvedCtxId > 0) {
          probeParams.contextId = resolvedCtxId;
        }
        const probeRes = await entry.session.send('Runtime.evaluate', probeParams, 2000).catch(() => null);
        if (probeRes?.result?.value === true) {
          return true;
        }
      }
      if (typeof resolvedCtxId === 'number' && resolvedCtxId > 0) {
        const res = await entry.session
          .send('Runtime.evaluate', { expression: expr, contextId: resolvedCtxId, returnByValue: true }, evalTimeoutMs > 0 ? evalTimeoutMs : 5000)
          .catch(() => null);
        if (res && res.result && res.result.value && res.result.value.ok) {
          entry.chatExecVizHash = res.result.value.codeHash || hash;
          return true;
        }
        return false;
      }
      const evalRes =
        evalTimeoutMs > 0
          ? await entry.session.evaluate(expr, false, evalTimeoutMs).catch(() => null)
          : await entry.session.evaluate(expr).catch(() => null);
      if (evalRes && evalRes.ok) {
        entry.chatExecVizHash = evalRes.codeHash || hash;
        return true;
      }
      return false;
    } finally {
      entry.chatExecVizInFlight = false;
    }
  }

  // ── Channel 15: Memory Panel (auto-delivered) ──────────────────────────────
  _hasMemoryPanelFile() {
    try {
      return fs.existsSync(path.join(this.rootDir, 'memory-panel.js'));
    } catch {
      return false;
    }
  }

  _hasMemoryPanelCssFile() {
    try {
      return fs.existsSync(path.join(this.rootDir, 'lib', 'memory-panel.css'));
    } catch {
      return false;
    }
  }

  _isMemoryPanelEnabled(cfgOverride = null) {
    try {
      const cfg = cfgOverride || this.cdp?.readConfig?.();
      if (cfg?.memoryPanel === 'off' || cfg?.memoryPanel === false) return false;
      return typeof isMemoryPluginInstalled === 'function' ? isMemoryPluginInstalled() : false;
    } catch {
      return false;
    }
  }

  _isAutoUpdateEnabled(cfgOverride = null) {
    try {
      const cfg = cfgOverride || this.cdp?.readConfig?.();
      return cfg?.autoUpdate !== 'off' && cfg?.autoUpdate !== false;
    } catch {
      return true;
    }
  }

  _ensureMemoryPanelExpr(cfgOverride = null, cacheOpts = undefined) {
    const cfg = cfgOverride || (typeof this.cdp?.readConfig === 'function' ? this.cdp.readConfig() : null);
    if (
      typeof this.cdp?.buildMemoryPanelChannelExpression !== 'function' ||
      !this._hasMemoryPanelFile() ||
      !this._isMemoryPanelEnabled(cfg)
    ) {
      this.memoryPanelExpr = '';
      this.memoryPanelHash = '';
      return '';
    }
    if (this.memoryPanelExpr && this.memoryPanelHash) {
      return this.memoryPanelExpr;
    }
    const opts = cacheOpts !== undefined ? cacheOpts : this._getChannelCacheOpts(true);
    const expr = opts
      ? this.cdp.buildMemoryPanelChannelExpression(cfg, opts)
      : this.cdp.buildMemoryPanelChannelExpression(cfg);
    if (cacheOpts === undefined && opts && this.running) {
      this._scheduleBundleCacheFlush();
    }
    const next = typeof expr === 'string' ? expr : '';
    this.memoryPanelExpr = next;
    this.memoryPanelHash = next ? this._resolveExprHash(next) : '';
    return this.memoryPanelExpr;
  }

  _getMemoryPanelCleanupExpression() {
    return (
      this.cdp?.MEMORY_PANEL_REMOVE_EXPRESSION ||
      "(() => { try { (window.__agPrismMemoryPanel || globalThis.__agPrismMemoryPanel)?.destroy?.(); } catch {} try { document.getElementById?.('ag-prism-memory-panel-css')?.remove?.(); } catch {} try { document.getElementById?.('ag-prism-memory-modal')?.remove?.(); } catch {} try { document.querySelectorAll?.('[data-testid=\"ag-prism-memory-button\"], .ag-mem-sb-btn')?.forEach?.((n) => n.remove?.()); } catch {} try { delete window.__agPrismMemoryPanel; delete globalThis.__agPrismMemoryPanel; delete window.__agPrismMemoryPanelHash; delete globalThis.__agPrismMemoryPanelHash; delete window.__agPrismMemoryResolve; delete globalThis.__agPrismMemoryResolve; } catch {} return { ok: true, status: 'off' }; })()"
    );
  }

  async _resetMemoryPanelEntryState(entry, session = entry?.session) {
    if (!entry) return;
    if (entry.memoryPanelScriptId && session && !session.closed) {
      await session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.memoryPanelScriptId })
        .catch(() => {});
    }
    entry.memoryPanelScriptId = null;
    entry.memoryPanelHash = '';
    entry.memoryPanelScriptHash = '';
    entry.memoryPanelInFlight = false;
  }

  async _deliverMemoryPanelToEntry(
    entry,
    cfgOverride = null,
    { forceReplaceScript = false, forceEval = false, runCleanup = false, executionContextId = null, evalTimeoutMs = 4500 } = {}
  ) {
    if (!entry || entry.session.closed) return false;
    if (entry.memoryPanelInFlight) return false;
    const cfg = cfgOverride || (typeof this.cdp?.readConfig === 'function' ? this.cdp.readConfig() : null);
    const enabled = this._isMemoryPanelEnabled(cfg) && this._hasMemoryPanelFile();
    entry.memoryPanelInFlight = true;
    try {
      if (!enabled) {
        if (entry.memoryPanelScriptId) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.memoryPanelScriptId })
            .catch(() => {});
          entry.memoryPanelScriptId = null;
        }
        entry.memoryPanelScriptHash = '';
        if ((runCleanup || entry.memoryPanelHash) && !entry.session.closed) {
          await entry.session.evaluate(this._getMemoryPanelCleanupExpression(), false, 3500).catch(() => null);
        }
        const disabledMemBinding = this.cdp?.MEMORY_BINDING || MEMORY_BINDING;
        if (disabledMemBinding && !entry.session.closed) {
          await entry.session.send('Runtime.removeBinding', { name: disabledMemBinding }, 2000).catch(() => {});
        }
        entry.memoryPanelHash = '';
        return false;
      }
      const expr = this._ensureMemoryPanelExpr(cfg);
      if (!expr) return false;
      const memoryBindingName = this.cdp?.MEMORY_BINDING || MEMORY_BINDING;
      if (memoryBindingName && !entry.session.closed) {
        await entry.session.send('Runtime.addBinding', { name: memoryBindingName }, 2600).catch(() => {});
      }
      const hash = this.memoryPanelHash || this._resolveExprHash(expr);
      if (hash && !this.memoryPanelHash) {
        this.memoryPanelHash = hash;
      }
      if (forceReplaceScript || !entry.memoryPanelScriptId || entry.memoryPanelScriptHash !== hash) {
        if (entry.memoryPanelScriptId) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.memoryPanelScriptId })
            .catch(() => {});
          entry.memoryPanelScriptId = null;
        }
        const addRes = await entry.session
          .send('Page.addScriptToEvaluateOnNewDocument', { source: expr })
          .catch(() => null);
        if (addRes && addRes.identifier) {
          entry.memoryPanelScriptId = addRes.identifier;
          entry.memoryPanelScriptHash = hash;
        } else {
          entry.memoryPanelScriptHash = '';
        }
      }
      const resolvedCtxId =
        typeof executionContextId === 'number' && executionContextId > 0
          ? executionContextId
          : this._findCurrentMainDefaultContextId(entry);
      const hasCssFile = this._hasMemoryPanelCssFile();
      if (!forceEval && hash && entry.memoryPanelHash === hash) {
        const probeParams = {
          expression: `(() => Boolean((globalThis.__agPrismMemoryPanel || window.__agPrismMemoryPanel) && (window.__agPrismMemoryPanelHash === ${serializeJsonForEval(hash)} || globalThis.__agPrismMemoryPanelHash === ${serializeJsonForEval(hash)}) && (${hasCssFile ? "Boolean(document.getElementById('ag-prism-memory-panel-css'))" : 'true'})))()`,
          returnByValue: true,
        };
        if (typeof resolvedCtxId === 'number' && resolvedCtxId > 0) {
          probeParams.contextId = resolvedCtxId;
        }
        const probeRes = await entry.session.send('Runtime.evaluate', probeParams, 2000).catch(() => null);
        if (probeRes?.result?.value === true) {
          return true;
        }
      }
      if (typeof resolvedCtxId === 'number' && resolvedCtxId > 0) {
        const res = await entry.session
          .send('Runtime.evaluate', { expression: expr, contextId: resolvedCtxId, returnByValue: true }, evalTimeoutMs > 0 ? evalTimeoutMs : 5000)
          .catch(() => null);
        if (res && res.result && res.result.value && res.result.value.ok) {
          entry.memoryPanelHash = res.result.value.codeHash || hash;
          return true;
        }
        return false;
      }
      const evalRes =
        evalTimeoutMs > 0
          ? await entry.session.evaluate(expr, false, evalTimeoutMs).catch(() => null)
          : await entry.session.evaluate(expr).catch(() => null);
      if (evalRes && evalRes.ok) {
        entry.memoryPanelHash = evalRes.codeHash || hash;
        return true;
      }
      return false;
    } finally {
      entry.memoryPanelInFlight = false;
    }
  }

  // ── Channel 10: Mascot Rig ─────────────────────────────────────────────────
  _hasMascotFile() {
    try {
      return fs.existsSync(path.join(this.rootDir, 'dual-mascot-rig.js'));
    } catch {
      return false;
    }
  }

  _isMascotEnabled(cfgOverride = null) {
    try {
      const cfg = cfgOverride || this.cdp?.readConfig?.();
      if (typeof this.cdp?.shouldEnableMascot === 'function') {
        return Boolean(this.cdp.shouldEnableMascot(cfg));
      }
      return cfg?.mascot !== 'off' && cfg?.mascot !== false;
    } catch {
      return true;
    }
  }

  _getMascotCfgSig(cfgOverride = null) {
    try {
      const cfg = cfgOverride || this.cdp?.readConfig?.() || {};
      return cfg.mascot === 'off' || cfg.mascot === false ? 'off' : String(cfg.mascot || 'crab');
    } catch {
      return 'crab';
    }
  }

  _setMascotExpr(expr) {
    const next = typeof expr === 'string' ? expr : '';
    this.mascotExpr = next;
    this._mascotHashSource = next;
    this.mascotCodeHash = this._resolveExprHash(next);
    return next;
  }

  _buildMascotExprForConfig(cfgOverride = null, cacheOpts = undefined) {
    const cfg = cfgOverride || (typeof this.cdp?.readConfig === 'function' ? this.cdp.readConfig() : null);
    if (
      typeof this.cdp?.buildMascotChannelExpression !== 'function' ||
      !this._hasMascotFile() ||
      !this._isMascotEnabled(cfg)
    ) {
      return this._setMascotExpr('');
    }
    const opts = cacheOpts !== undefined ? cacheOpts : this._getChannelCacheOpts(true);
    const expr = opts
      ? this.cdp.buildMascotChannelExpression(cfg, opts)
      : this.cdp.buildMascotChannelExpression(cfg);
    if (cacheOpts === undefined && opts && this.running) {
      this._scheduleBundleCacheFlush();
    }
    return this._setMascotExpr(expr);
  }

  _getMascotExprHash(expr = this.mascotExpr) {
    const str = typeof expr === 'string' ? expr : '';
    if (!str) return '';
    if (str === this._mascotHashSource && this.mascotCodeHash) {
      return this.mascotCodeHash;
    }
    const hash = this._resolveExprHash(str);
    if (str === this.mascotExpr) {
      this._mascotHashSource = str;
      this.mascotCodeHash = hash;
    }
    return hash;
  }

  _getMascotCleanupExpression() {
    return (
      this.cdp?.MASCOT_REMOVE_EXPRESSION ||
      "(() => { try { window.__agDualMascotRig?.dispose?.(); } catch {} try { window.__agPrism?.unmountMascot?.(); } catch {} try { (window.__agPrism || window.__agClaudeStyle)?.sync?.(); } catch {} try { document.querySelectorAll?.('.ag-cs-crab, .ag-cs-dual-stage, .ag-cs-crab-stage, .ag-cs-mascot-stage, .ag-v2-mascot-stage').forEach((n) => { try { n.__agMascotApi?.dispose?.(); } catch {} n.remove?.(); }); } catch {} try { document.querySelectorAll?.('[data-ag-cs-crab-anchor]').forEach((n) => n.removeAttribute?.('data-ag-cs-crab-anchor')); } catch {} try { document.documentElement?.removeAttribute?.('data-ag-cs-has-crab'); document.documentElement?.removeAttribute?.('data-ag-cs-mascot-drag'); } catch {} try { delete window.__agDualMascotRig; delete globalThis.__agDualMascotRig; delete window.__agPrismMascotArt; delete globalThis.__agPrismMascotArt; } catch {} return { ok: true, status: 'off' }; })()"
    );
  }

  async _resetMascotEntryState(entry, session = entry?.session) {
    if (!entry) return;
    if (entry.mascotScriptId && session && !session.closed) {
      await session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.mascotScriptId })
        .catch(() => {});
    }
    entry.mascotScriptId = null;
    entry.mascotMounted = false;
    entry.lastMascotSig = '';
    entry.lastMascotScriptSig = '';
  }

  async _syncMascotOnEntry(
    entry,
    cfgNow,
    {
      expr = null,
      hash = '',
      enabled = null,
      probe = null,
      forceReplaceScript = false,
      forceEval = false,
      runCleanup = false,
      evalTimeoutMs = 4500,
      cleanupTimeoutMs = 3500,
    } = {}
  ) {
    if (!entry || entry.session.closed) return;
    const isEnabled = enabled !== null ? Boolean(enabled) : this._hasMascotFile() && this._isMascotEnabled(cfgNow);
    if (isEnabled) {
      const activeExpr = expr || this.mascotExpr || this._buildMascotExprForConfig(cfgNow);
      if (!activeExpr) return;
      const mHash = hash || this._getMascotExprHash(activeExpr);
      const mSig = `${this._getMascotCfgSig(cfgNow)}:${mHash}`;
      if (forceReplaceScript || !entry.mascotScriptId || entry.lastMascotScriptSig !== mSig) {
        if (entry.mascotScriptId) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.mascotScriptId })
            .catch(() => {});
          entry.mascotScriptId = null;
        }
        const mAdd = await entry.session
          .send('Page.addScriptToEvaluateOnNewDocument', { source: activeExpr })
          .catch(() => null);
        if (mAdd && mAdd.identifier) {
          entry.mascotScriptId = mAdd.identifier;
          entry.lastMascotScriptSig = mSig;
        } else {
          entry.lastMascotScriptSig = '';
        }
      }
      const inPageHashMismatch = Boolean(
        this._hasStructuredExprHash() && mHash && probe && probe.mascotCodeHash !== mHash
      );
      const needsEval = forceEval || !probe || !probe.hasMascot || inPageHashMismatch;
      if (needsEval && !entry.session.closed) {
        const evalRes =
          evalTimeoutMs > 0
            ? await entry.session.evaluate(activeExpr, false, evalTimeoutMs).catch(() => null)
            : await entry.session.evaluate(activeExpr).catch(() => null);
        if (evalRes && evalRes.ok) {
          entry.mascotMounted = true;
          entry.lastMascotSig = mSig;
        }
      }
      return;
    }

    const hadBefore = Boolean(entry.mascotScriptId || entry.mascotMounted);
    if (entry.mascotScriptId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.mascotScriptId })
        .catch(() => {});
      entry.mascotScriptId = null;
    }
    if ((runCleanup || hadBefore || probe?.hasMascot) && !entry.session.closed) {
      if (cleanupTimeoutMs > 0) {
        await entry.session.evaluate(this._getMascotCleanupExpression(), false, cleanupTimeoutMs).catch(() => null);
      } else {
        await entry.session.evaluate(this._getMascotCleanupExpression()).catch(() => null);
      }
    }
    entry.mascotMounted = false;
    entry.lastMascotSig = '';
    entry.lastMascotScriptSig = '';
  }

  // ── Channel 12: Home Studio (on-demand / delayed) ──────────────────────────
  _hasHomeStudioFile() {
    try {
      return fs.existsSync(path.join(this.rootDir, 'home-studio-panel.js'));
    } catch {
      return false;
    }
  }

  _isHomeStudioEnabled(cfgOverride = null) {
    try {
      const cfg = cfgOverride || this.cdp?.readConfig?.();
      if (typeof this.cdp?.shouldEnableHomeStudio === 'function') {
        return Boolean(this.cdp.shouldEnableHomeStudio(cfg));
      }
      if (cfg?.homeStudio === 'off' || cfg?.homeStudio === false) return false;
      return (cfg?.homeLayout || cfg?.homeMode || 'studio') === 'studio';
    } catch {
      return true;
    }
  }

  _getHomeStudioCfgSig(cfgOverride = null) {
    try {
      const cfg = cfgOverride || this.cdp?.readConfig?.() || {};
      return this._isHomeStudioEnabled(cfg) ? 'studio' : 'off';
    } catch {
      return 'studio';
    }
  }

  _setHomeStudioExpr(expr) {
    const next = typeof expr === 'string' ? expr : '';
    this.homeStudioExpr = next;
    this._homeStudioHashSource = next;
    this.homeStudioCodeHash = this._resolveExprHash(next);
    return next;
  }

  _buildHomeStudioExprForConfig(cfgOverride = null, cacheOpts = undefined) {
    const cfg = cfgOverride || (typeof this.cdp?.readConfig === 'function' ? this.cdp.readConfig() : null);
    if (
      typeof this.cdp?.buildHomeStudioChannelExpression !== 'function' ||
      !this._hasHomeStudioFile() ||
      !this._isHomeStudioEnabled(cfg)
    ) {
      return this._setHomeStudioExpr('');
    }
    const opts = cacheOpts !== undefined ? cacheOpts : this._getChannelCacheOpts(true);
    const expr = opts
      ? this.cdp.buildHomeStudioChannelExpression(cfg, opts)
      : this.cdp.buildHomeStudioChannelExpression(cfg);
    if (cacheOpts === undefined && opts && this.running) {
      this._scheduleBundleCacheFlush();
    }
    return this._setHomeStudioExpr(expr);
  }

  _getHomeStudioExprHash(expr = this.homeStudioExpr) {
    const str = typeof expr === 'string' ? expr : '';
    if (!str) return '';
    if (str === this._homeStudioHashSource && this.homeStudioCodeHash) {
      return this.homeStudioCodeHash;
    }
    const hash = this._resolveExprHash(str);
    if (str === this.homeStudioExpr) {
      this._homeStudioHashSource = str;
      this.homeStudioCodeHash = hash;
    }
    return hash;
  }

  _getHomeStudioCleanupExpression() {
    return (
      this.cdp?.HOME_STUDIO_REMOVE_EXPRESSION ||
      "(() => { try { (window.__agPrism || window.__agClaudeStyle)?.detachHomeStudio?.(); } catch {} try { document.getElementById?.('ag-prism-studio-v101-css')?.remove?.(); } catch {} try { document.querySelectorAll?.('.ag-cs-home-panel-seat, .ag-cs-home-panel')?.forEach?.((n) => n.remove()); } catch {} try { document.documentElement?.removeAttribute?.('data-ag-prism-scope'); } catch {} try { delete window.__agPrismHomeStudioPanel; delete globalThis.__agPrismHomeStudioPanel; delete window.__agHomeStudioPanel; delete globalThis.__agHomeStudioPanel; } catch {} return { ok: true, status: 'off' }; })()"
    );
  }

  async _resetHomeStudioEntryState(entry, session = entry?.session) {
    if (!entry) return;
    if (entry.homeStudioScriptId && session && !session.closed) {
      await session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.homeStudioScriptId })
        .catch(() => {});
    }
    entry.homeStudioScriptId = null;
    entry.homeStudioMounted = false;
    entry.lastHomeStudioSig = '';
    entry.lastHomeStudioScriptSig = '';
  }

  async _syncHomeStudioOnEntry(
    entry,
    cfgNow,
    {
      expr = null,
      hash = '',
      enabled = null,
      probe = null,
      forceReplaceScript = false,
      forceEval = false,
      runCleanup = false,
      evalTimeoutMs = 4500,
      cleanupTimeoutMs = 3500,
    } = {}
  ) {
    if (!entry || entry.session.closed) return;
    const isEnabled = enabled !== null ? Boolean(enabled) : this._hasHomeStudioFile() && this._isHomeStudioEnabled(cfgNow);
    if (isEnabled) {
      const activeExpr = expr || this.homeStudioExpr || this._buildHomeStudioExprForConfig(cfgNow);
      if (!activeExpr) return;
      const hsHash = hash || this._getHomeStudioExprHash(activeExpr);
      const hsSig = `${this._getHomeStudioCfgSig(cfgNow)}:${hsHash}`;
      if (forceReplaceScript || !entry.homeStudioScriptId || entry.lastHomeStudioScriptSig !== hsSig) {
        if (entry.homeStudioScriptId) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.homeStudioScriptId })
            .catch(() => {});
          entry.homeStudioScriptId = null;
        }
        const hsAdd = await entry.session
          .send('Page.addScriptToEvaluateOnNewDocument', { source: activeExpr })
          .catch(() => null);
        if (hsAdd && hsAdd.identifier) {
          entry.homeStudioScriptId = hsAdd.identifier;
          entry.lastHomeStudioScriptSig = hsSig;
        } else {
          entry.lastHomeStudioScriptSig = '';
        }
      }
      const inPageHashMismatch = Boolean(
        this._hasStructuredExprHash() && hsHash && probe && probe.homeStudioCodeHash !== hsHash
      );
      const needsEval = forceEval || !probe || !probe.hasHomeStudio || inPageHashMismatch;
      if (needsEval && !entry.session.closed) {
        const evalRes =
          evalTimeoutMs > 0
            ? await entry.session.evaluate(activeExpr, false, evalTimeoutMs).catch(() => null)
            : await entry.session.evaluate(activeExpr).catch(() => null);
        if (evalRes && evalRes.ok) {
          entry.homeStudioMounted = !evalRes.skippedByLiveCfg;
          entry.lastHomeStudioSig = hsSig;
        }
      }
      return;
    }

    const hadBefore = Boolean(entry.homeStudioScriptId || entry.homeStudioMounted);
    if (entry.homeStudioScriptId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.homeStudioScriptId })
        .catch(() => {});
      entry.homeStudioScriptId = null;
    }
    if ((runCleanup || hadBefore || probe?.hasHomeStudio) && !entry.session.closed) {
      if (cleanupTimeoutMs > 0) {
        await entry.session.evaluate(this._getHomeStudioCleanupExpression(), false, cleanupTimeoutMs).catch(() => null);
      } else {
        await entry.session.evaluate(this._getHomeStudioCleanupExpression()).catch(() => null);
      }
    }
    entry.homeStudioMounted = false;
    entry.lastHomeStudioSig = '';
    entry.lastHomeStudioScriptSig = '';
  }

  async _deliverHomeStudioChannelToEntry(entry, executionContextId = null) {
    if (!entry || entry.session.closed) return false;
    if (entry._homeStudioChannelInFlight) return false;
    const cfgNow = typeof this.cdp?.readConfig === 'function' ? this.cdp.readConfig() : null;
    if (!this._hasHomeStudioFile() || !this._isHomeStudioEnabled(cfgNow)) return false;
    const expr = this.homeStudioExpr || this._buildHomeStudioExprForConfig(cfgNow);
    if (!expr) return false;
    const hsHash = this._getHomeStudioExprHash(expr);
    const hsSig = `${this._getHomeStudioCfgSig(cfgNow)}:${hsHash}`;
    entry._homeStudioChannelInFlight = true;
    try {
      if (!entry.homeStudioScriptId || entry.lastHomeStudioScriptSig !== hsSig) {
        if (entry.homeStudioScriptId) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.homeStudioScriptId })
            .catch(() => {});
          entry.homeStudioScriptId = null;
        }
        const hsAdd = await entry.session
          .send('Page.addScriptToEvaluateOnNewDocument', { source: expr })
          .catch(() => null);
        if (hsAdd && hsAdd.identifier) {
          entry.homeStudioScriptId = hsAdd.identifier;
          entry.lastHomeStudioScriptSig = hsSig;
        }
      }
      const evalParams = { expression: expr, returnByValue: true };
      if (typeof executionContextId === 'number' && executionContextId > 0) {
        evalParams.contextId = executionContextId;
      }
      const res = await entry.session.send('Runtime.evaluate', evalParams, 5000).catch(() => null);
      if (res && res.result && res.result.value && res.result.value.ok) {
        entry.homeStudioMounted = !res.result.value.skippedByLiveCfg;
        entry.lastHomeStudioSig = hsSig;
        return true;
      }
      return false;
    } finally {
      entry._homeStudioChannelInFlight = false;
    }
  }

  // ── Telemetry, Metrics & Usage Rollup (120s idle release) ──────────────────
  _isTelemetryDisabled(cfgOverride = null) {
    try {
      const cfg = cfgOverride || this.cdp?.readConfig?.();
      return (
        cfg?.telemetryModule === 'off' ||
        cfg?.telemetryModule === false ||
        cfg?.telemetryPulse === 'off' ||
        cfg?.telemetryPulse === false
      );
    } catch {
      return false;
    }
  }

  _releaseIdleTelemetry(force = false) {
    if (!this._lazyStore && !this._lazyUsage && !this._lazyLsClient && !this._backendSummariesCache && !this._localAppConvCache) {
      return false;
    }
    if ((this._telemetryInFlight || 0) > 0) {
      return false;
    }
    if (!force) {
      const idleMs = Date.now() - (this._lastTelemetryActivityAt || 0);
      if (idleMs < 120000) return false;
      if (
        this._lazyUsage?.syncing ||
        this._lazyUsage?.ledger?.diskWrites > 0 ||
        this._lazyUsage?.ledger?.diskSummaryPending ||
        this._lazyStore?.background?.active
      ) {
        return false;
      }
    }
    const storeClient = this._lazyStore?.client || null;
    const lsClient = this._lazyLsClient && this._lazyLsClient !== storeClient ? this._lazyLsClient : null;
    const targets = [this._lazyUsage, this._lazyStore, lsClient];
    this._lazyUsage = null;
    this._lazyStore = null;
    this._lazyLsClient = null;
    this._backendSummariesCache = null;
    this._backendSummariesAt = 0;
    this._localAppConvCache = null;
    this._flushUsageDiskCache();
    this._usageDiskCache = null;
    for (const svc of targets) {
      if (!svc) continue;
      try {
        if (typeof svc.dispose === 'function') svc.dispose();
        else if (typeof svc.close === 'function') svc.close();
      } catch {}
    }
    return true;
  }

  resolveTelemetryDataDir() {
    if (this._telemetryDataDir) return this._telemetryDataDir;
    const sidecarBase = path.join(os.homedir(), '.gemini', 'antigravity', 'sidecar_data');
    const slateDir = path.join(sidecarBase, 'agy-slate', 'telemetry');
    const legacyDir = path.join(sidecarBase, 'obsidian-prism', 'telemetry');
    const dir = !fs.existsSync(slateDir) && fs.existsSync(legacyDir) ? legacyDir : slateDir;
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {}
    this._telemetryDataDir = dir;
    return dir;
  }

  syncClientCdpPort(clientOrStore) {
    if (!clientOrStore) return null;
    const activePort = discoverActivePort(this.overridePort, this.portFile);
    if (activePort) {
      if (typeof clientOrStore.setCdpPort === 'function') {
        clientOrStore.setCdpPort(activePort);
      } else {
        clientOrStore.cdpPort = activePort;
        if (clientOrStore.client) clientOrStore.client.cdpPort = activePort;
      }
    }
    return activePort;
  }

  async _ensureLazyDesktopUsage() {
    if (this._lazyUsage || !this._lazyStore) return this._lazyUsage;
    const telemetryDataDir = this.resolveTelemetryDataDir();
    const usageModUrl = new URL('../../vendor/pulse-dashboard/sidecars/panel/usage.mjs', import.meta.url);
    const { DesktopUsage } = await import(usageModUrl.href);
    this._lazyUsage = new DesktopUsage(this._lazyStore, { dataDir: telemetryDataDir });
    this._lazyStore.onTrajectory = (scope, id, raw, options) =>
      typeof this._lazyUsage.ingestLive === 'function'
        ? this._lazyUsage.ingestLive(scope, id, raw, options)
        : this._lazyUsage.ingest(scope, id, raw);
    this._lazyStore.onBackgroundResult = (scope, id, jobDb, options) =>
      typeof this._lazyUsage.ingestDisk === 'function'
        ? this._lazyUsage.ingestDisk(scope, id, jobDb, options)
        : undefined;
    return this._lazyUsage;
  }

  _resolveEntryScopeKey(entry) {
    if (!entry || typeof entry !== 'object') return 'local';
    return resolveUsageScopeKey({ entry });
  }

  _getRendererRpcCandidates(opts = null) {
    const preferredEntry = opts?.preferredEntry || null;
    const explicitScope = normalizeUsageScopeKey(opts?.scopeKey || '');
    const preferredValid = Boolean(
      preferredEntry &&
        preferredEntry.session &&
        !preferredEntry.session.closed &&
        !/^(?:devtools|chrome-extension|chrome|about):/i.test(String(preferredEntry.url || ''))
    );
    if (opts?.strictEntry === true) {
      return preferredValid ? [preferredEntry] : [];
    }
    const targetScope = explicitScope || (preferredValid ? this._resolveEntryScopeKey(preferredEntry) : '');
    const out = [];
    if (preferredValid) {
      out.push(preferredEntry);
    }
    const others = [];
    if (this.sessions && typeof this.sessions.values === 'function') {
      for (const entry of this.sessions.values()) {
        if (!entry || entry === preferredEntry || !entry.session || entry.session.closed) continue;
        const url = String(entry.url || '');
        if (/^(?:devtools|chrome-extension|chrome|about):/i.test(url)) continue;
        const entryScope = this._resolveEntryScopeKey(entry);
        if (targetScope && entryScope !== targetScope) continue;
        const isLocalHost = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(url);
        const isLocalScope = entryScope === 'local';
        others.push({
          entry,
          score: (isLocalScope ? 4 : 0) + (isLocalHost ? 2 : 0) + (entry.healthyStreak > 0 ? 1 : 0),
        });
      }
    }
    others.sort((a, b) => b.score - a.score);
    for (const x of others) out.push(x.entry);
    return out;
  }

  _createScopedRendererClient(entry, scopeKey, extraOpts = null) {
    const normalizedEntry =
      entry && !entry.session && typeof entry.evaluate === 'function' ? { session: entry, url: '' } : entry;
    const safeScope = normalizeUsageScopeKey(scopeKey) || 'local';
    const routeOpts = {
      preferredEntry: normalizedEntry,
      scopeKey: safeScope,
      ...(extraOpts?.strictEntry ? { strictEntry: true } : {}),
    };
    return {
      server: { port: 0, csrf: '', pid: 0, mode: 'renderer-proxy', scopeKey: safeScope },
      call: (method, body = {}) => this._invokeRendererLsRpc(method, body, routeOpts),
      trajectory: (cascadeId) => this._invokeRendererLsRpc('GetCascadeTrajectory', { cascadeId }, routeOpts),
      generatorMetadata: (cascadeId, generatorMetadataOffset = 0) =>
        this._invokeRendererLsRpc(
          'GetCascadeTrajectoryGeneratorMetadata',
          { cascadeId, generatorMetadataOffset },
          { ...routeOpts, timeoutMs: 6000 }
        ),
    };
  }

  _resolveActiveRpcScope() {
    const asyncCtx = RPC_ROUTE_STORAGE.getStore();
    if (asyncCtx && asyncCtx.daemon === this) {
      const sc =
        normalizeUsageScopeKey(asyncCtx.scopeKey || '') ||
        (asyncCtx.preferredEntry ? this._resolveEntryScopeKey(asyncCtx.preferredEntry) : '');
      return sc || 'local';
    }
    return 'local';
  }

  async _invokeRendererLsRpc(methodOrEntry, body = {}, opts = null, maybeTimeout = null) {
    let method = methodOrEntry;
    let params = body;
    let callOpts = opts;
    if (methodOrEntry && typeof methodOrEntry === 'object' && typeof body === 'string') {
      const preferredEntry = methodOrEntry.session ? methodOrEntry : { session: methodOrEntry, url: '' };
      method = body;
      params = opts && typeof opts === 'object' ? opts : {};
      callOpts =
        typeof maybeTimeout === 'number'
          ? { preferredEntry, timeoutMs: maybeTimeout }
          : { preferredEntry, ...(maybeTimeout && typeof maybeTimeout === 'object' ? maybeTimeout : {}) };
    }
    const asyncCtx = RPC_ROUTE_STORAGE.getStore();
    const routeOpts =
      callOpts && typeof callOpts === 'object'
        ? callOpts
        : typeof callOpts === 'number'
          ? { ...(asyncCtx && asyncCtx.daemon === this ? asyncCtx : {}), timeoutMs: callOpts }
          : asyncCtx && asyncCtx.daemon === this
            ? asyncCtx
            : null;
    const candidates = this._getRendererRpcCandidates(routeOpts);
    if (!candidates.length) {
      throw new Error('Waiting for Antigravity host window connection');
    }
    const expr = buildRendererRpcExpression(method, params);
    const customTimeout = Number(routeOpts?.timeoutMs);
    const timeoutMs =
      Number.isFinite(customTimeout) && customTimeout > 0
        ? customTimeout
        : method === 'Probe'
          ? 2600
          : method === 'GetCascadeTrajectoryGeneratorMetadata'
            ? 6000
            : 12000;
    let lastErr = null;
    for (const entry of candidates) {
      try {
        const res = await entry.session.evaluate(expr, true, timeoutMs);
        if (!res || res.ok !== true) {
          lastErr = new Error(String(res?.error || 'renderer_ls_unavailable'));
          continue;
        }
        const raw = res.data;
        if (method === 'Probe') return raw;
        if (method === 'GetUserStatus') {
          const normalized = normalizeRendererUserStatus(raw);
          const labels = extractModelLabelMap(normalized);
          if (labels.size > 0) {
            if (!this._rendererModelLabels) this._rendererModelLabels = new Map();
            for (const [k, v] of labels.entries()) {
              if (this._rendererModelLabels.size >= 256 && !this._rendererModelLabels.has(k)) break;
              this._rendererModelLabels.set(k, v);
            }
          }
          return normalized;
        }
        if (method === 'RetrieveUserQuotaSummary') {
          return normalizeRendererQuotaSummary(raw);
        }
        if (method === 'GetAllCascadeTrajectories') {
          const scopeHint = normalizeUsageScopeKey(raw?.scopeHint || '');
          const normalized = normalizeRendererSummaries(raw);
          const inferredRemote =
            (scopeHint && scopeHint !== 'local' ? scopeHint : '') ||
            inferRemoteScopeFromSummariesOrItems(Object.values(normalized?.trajectorySummaries || {}));
          if (inferredRemote) {
            entry.detectedScopeKey = inferredRemote;
            entry._usageScopeVerified = true;
            if (routeOpts?.scopeKey === 'local' && !routeOpts?.preferredEntry) {
              lastErr = new Error('renderer_scope_mismatch');
              continue;
            }
          }
          if (scopeHint) {
            Object.defineProperty(normalized, '_scopeHint', {
              value: scopeHint,
              enumerable: false,
              configurable: true,
            });
          }
          return normalized;
        }
        if (method === 'GetCascadeTrajectory' || method === 'GetCascadeTrajectoryGeneratorMetadata') {
          return normalizeRendererTrajectory(raw, params?.cascadeId, this._rendererModelLabels || null);
        }
        return raw;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('Antigravity renderer telemetry channel unavailable');
  }

  async ensureMetricsCollector() {
    if (this._customMetricsProvider) return this._customMetricsProvider;
    if (this._lazyStore) {
      return async (input) => {
        this.syncClientCdpPort(this._lazyStore);
        const safeId = input?.conversationId && GUID_RE.test(input.conversationId) ? input.conversationId : null;
        const base = await this._lazyStore.snapshot({
          conversationId: safeId,
          force: Boolean(input?.force),
          quotaRefresh: Boolean(input?.quotaRefresh),
          selectLatest: input?.selectLatest === false ? false : true,
        });
        let usageSnap = null;
        if (input?.includeUsage === true) {
          if (!this._lazyUsage) {
            await this._ensureLazyDesktopUsage().catch(() => null);
          }
          if (this._lazyUsage) {
            if (input?.force) void this._lazyUsage.sync(true);
            usageSnap = await this._lazyUsage
              .snapshot({ groups: Array.isArray(base?.groups) ? base.groups : null })
              .catch(() => null);
          }
        }
        return { ...base, usage: usageSnap };
      };
    }
    const telemetryDataDir = this.resolveTelemetryDataDir();
    const activePort = discoverActivePort(this.overridePort, this.portFile);
    const storeModUrl = new URL('../../vendor/pulse-dashboard/sidecars/panel/store.mjs', import.meta.url);
    const { MetricsStore } = await import(storeModUrl.href);
    this._lazyStore = new MetricsStore({
      dataDir: telemetryDataDir,
      rendererRpc: (m, b) => this._invokeRendererLsRpc(m, b, { scopeKey: 'local' }),
      ...(activePort ? { cdpPort: activePort } : {}),
    });
    return this.ensureMetricsCollector();
  }

  async ensureLsClient() {
    if (this._lazyLsClient) {
      this.syncClientCdpPort(this._lazyLsClient);
      return this._lazyLsClient;
    }
    if (this._lazyStore && this._lazyStore.client) {
      this._lazyLsClient = this._lazyStore.client;
      this._lazyLsClient.setScopeResolver?.(() => this._resolveActiveRpcScope());
      this.syncClientCdpPort(this._lazyLsClient);
      return this._lazyLsClient;
    }
    const activePort = discoverActivePort(this.overridePort, this.portFile);
    const clientModUrl = new URL('../../vendor/pulse-dashboard/sidecars/panel/client.mjs', import.meta.url);
    const { AntigravityClient } = await import(clientModUrl.href);
    this._lazyLsClient = new AntigravityClient({
      rendererRpc: (m, b) => this._invokeRendererLsRpc(m, b),
      scopeResolver: () => this._resolveActiveRpcScope(),
      ...(activePort ? { cdpPort: activePort } : {}),
    });
    return this._lazyLsClient;
  }

  async _fetchFullGeneratorMetadata(client, id) {
    if (typeof client._fetchMetadataOnly === 'function') {
      return await client._fetchMetadataOnly(id);
    }
    const allItems = [];
    let curOffset = 0;
    let totalGm = null;
    let totalSteps = 0;
    while (true) {
      const page = await client.call('GetCascadeTrajectoryGeneratorMetadata', {
        cascadeId: id,
        generatorMetadataOffset: curOffset,
        includeMessages: false,
      });
      const chunk = page?.generatorMetadata || page?.generatorMetadatas || [];
      if (page?.numTotalGeneratorMetadata !== undefined && page?.numTotalGeneratorMetadata !== null) {
        totalGm = Number(page.numTotalGeneratorMetadata);
      }
      if (page?.numTotalSteps !== undefined && page?.numTotalSteps !== null) {
        totalSteps = Math.max(totalSteps, Number(page.numTotalSteps) || 0);
      }
      if (!chunk.length) break;
      allItems.push(...chunk);
      curOffset += chunk.length;
      if (totalGm !== null && curOffset >= totalGm) break;
    }
    return {
      numTotalSteps: totalSteps,
      numTotalGeneratorMetadata: totalGm !== null ? totalGm : allItems.length,
      trajectory: {
        cascadeId: id,
        steps: [],
        generatorMetadata: allItems,
      },
    };
  }

  _discoverLocalAppConversations() {
    return discoverLocalConversations({ host: 'app' });
  }

  _getDiscoveredSubagents(scopeKey = 'local') {
    const safeScope = normalizeUsageScopeKey(scopeKey) || 'local';
    if (!this._discoveredSubagentsByScope) return null;
    return this._discoveredSubagentsByScope.get(safeScope) || null;
  }

  async _fetchBackendTrajectorySummaries(client, usageCore, force = false, ctx = null) {
    const now = Date.now();
    const entry = ctx?.entry || null;
    let scopeKey = resolveUsageScopeKey({ explicitScopeKey: ctx?.scopeKey, entry });
    const makeBucketKey = (sc) => (entry?.pageId ? `${sc}::${entry.pageId}` : sc);
    const initialBucketKey = makeBucketKey(scopeKey);
    const ttlMs = typeof ctx?.ttlMs === 'number' && ctx.ttlMs > 0 ? ctx.ttlMs : 15000;
    if (!force && this._backendSummariesCache instanceof Map) {
      const hit = this._backendSummariesCache.get(initialBucketKey);
      if (hit && now - hit.at <= ttlMs) {
        return hit.pack;
      }
    }
    try {
      const raw = await client.call('GetAllCascadeTrajectories', {});
      const mapOrList = raw?.trajectorySummaries || {};
      const entries = Array.isArray(mapOrList)
        ? mapOrList.map((sum) => [sum?.cascadeId || sum?.id || '', sum])
        : Object.entries(mapOrList);
      const list = [];
      const byId = new Map();
      const toSec = (v) => {
        if (!v) return 0;
        if (typeof usageCore?.tsSec === 'function') {
          const n = Number(usageCore.tsSec(v) || 0);
          if (n > 0) return Math.floor(n);
        }
        if (typeof v === 'object' && v.seconds !== undefined) return Math.max(0, Math.floor(Number(v.seconds) || 0));
        if (typeof v === 'string') {
          const ms = Date.parse(v);
          if (Number.isFinite(ms) && ms > 0) return Math.floor(ms / 1000);
        }
        return 0;
      };
      const extractWs = (sum) => {
        const wsArr = sum?.workspaces || sum?.trajectoryMetadata?.workspaces;
        const out = [];
        if (Array.isArray(wsArr)) {
          for (const w of wsArr) {
            const uri = String(
              w?.workspaceFolderAbsoluteUri || w?.gitRootAbsoluteUri || w?.uri || w?.path || ''
            ).trim();
            if (uri) out.push(uri);
          }
        }
        const single = String(sum?.workspaceUri || sum?.workspacePath || sum?.trajectoryMetadata?.workspaceUri || '').trim();
        if (single && !out.includes(single)) out.push(single);
        let workspace = '';
        if (out.length > 0) {
          try {
            const decoded = decodeURIComponent(out[0].replace(/^file:\/\//i, '')).replace(/[\\/]+$/, '');
            workspace = decoded.split(/[\\/]/).filter(Boolean).pop() || '';
          } catch {
            workspace = out[0].replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean).pop() || '';
          }
        }
        return { workspace, workspaces: out };
      };

      for (const [rawId, sum] of entries) {
        const id = String(rawId || sum?.cascadeId || sum?.id || '').trim();
        if (!GUID_RE.test(id) || !sum || typeof sum !== 'object') continue;
        const meta = sum.trajectoryMetadata && typeof sum.trajectoryMetadata === 'object' ? sum.trajectoryMetadata : {};
        const rawParentId = String(
          sum.parentConversationId ||
            meta.parentConversationId ||
            sum.parentId ||
            sum.parentCascadeId ||
            sum.parentTrajectoryId ||
            meta.parentCascadeId ||
            meta.parentTrajectoryId ||
            ''
        ).trim();
        const lowId = id.toLowerCase();
        const parentId = rawParentId && rawParentId.toLowerCase() !== lowId ? rawParentId : '';
        const rawRootId = String(
          sum.rootConversationId || meta.rootConversationId || sum.rootId || sum.rootCascadeId || meta.rootCascadeId || ''
        ).trim();
        const rootId = rawRootId && rawRootId.toLowerCase() !== lowId ? rawRootId : '';
        const selfPoisonSum = Boolean(
          (rawParentId && rawParentId.toLowerCase() === lowId) ||
            (!parentId && rawRootId && rawRootId.toLowerCase() === lowId)
        );
        const subagent = Boolean(
          (typeof usageCore?.isSubagentSummary === 'function' && usageCore.isSubagentSummary(sum, id)) ||
            parentId ||
            rootId ||
            Number(meta.nestingDepth || sum.nestingDepth || 0) > 0 ||
            (!selfPoisonSum && sum.subagent === true) ||
            sum.isSubagent === true ||
            meta.isSubagent === true ||
            sum.subagentName ||
            meta.subagentName ||
            sum.swarmId ||
            meta.swarmId
        );
        const stepCount = Math.max(0, Number(sum.stepCount ?? sum.numTotalSteps ?? 0) || 0);
        const lastModifiedSec = toSec(sum.lastModifiedTime || sum.modifiedAt || sum.updatedAt);
        const createdSec = toSec(sum.createdTime || sum.createdAt) || lastModifiedSec;
        const { workspace, workspaces } = extractWs(sum);
        const item = {
          id,
          stepCount,
          lastModifiedSec,
          createdSec,
          subagent,
          ...(parentId ? { parentId } : {}),
          ...(rootId ? { rootId } : {}),
          ...(workspace ? { workspace } : {}),
          ...(workspaces.length ? { workspaces } : {}),
          title: String(sum.summary || sum.title || '').slice(0, 140),
          status: String(sum.status || ''),
        };
        list.push(item);
        byId.set(id.toLowerCase(), item);
      }

      if (scopeKey === 'local') {
        const inferredScope = resolveUsageScopeKey({
          explicitScopeKey: raw?._scopeHint || entry?.detectedScopeKey || '',
          entry,
          summaries: list,
        });
        if (inferredScope && inferredScope !== 'local') {
          scopeKey = inferredScope;
          if (entry && typeof entry === 'object') {
            entry.detectedScopeKey = scopeKey;
            entry._usageScopeVerified = true;
          }
        } else if (entry && typeof entry === 'object') {
          const hasExplicitLocalHint = normalizeUsageScopeKey(raw?._scopeHint || '') === 'local';
          const hasLocalFileWs = list.some(
            (it) =>
              Array.isArray(it.workspaces) &&
              it.workspaces.some((u) => /^file:\/\//i.test(String(u || '')) || /^[a-z]:[\\/]/i.test(String(u || '')))
          );
          if (hasExplicitLocalHint || hasLocalFileWs) {
            entry._usageScopeVerified = true;
          }
        }
      } else if (entry && typeof entry === 'object') {
        entry._usageScopeVerified = true;
      }

      if (client?.server?.mode === 'renderer-proxy') {
        const subMap = this._getDiscoveredSubagents(scopeKey);
        const allowLocalDiskScan = scopeKey === 'local' && (!entry || entry._usageScopeVerified === true);
        if (allowLocalDiskScan) {
          try {
            const diskCache = this._getUsageDiskCacheScope(scopeKey, false);
            let localRes;
            if (!force && this._localAppConvCache && Date.now() - this._localAppConvCache.at <= 4000) {
              localRes = this._localAppConvCache.res;
            } else {
              localRes = await this._discoverLocalAppConversations();
              this._localAppConvCache = { res: localRes, at: Date.now() };
            }
            const coldCandidates = [];
            for (const localEntry of localRes?.conversations || []) {
              const lid = String(localEntry?.id || '').toLowerCase();
              if (!GUID_RE.test(lid)) continue;
              const hasDbMtime = Number.isFinite(localEntry?.dbMtimeMs) && localEntry.dbMtimeMs > 0;
              const rawMtimeMs = hasDbMtime
                ? localEntry.dbMtimeMs
                : Number.isFinite(localEntry?.mtimeMs)
                ? localEntry.mtimeMs
                : 0;
              const mtimeSec = rawMtimeMs > 0 ? Math.floor(rawMtimeMs / 1000) : 0;
              const dbSize = Number.isFinite(localEntry?.dbSize) && localEntry.dbSize > 0 ? Math.floor(localEntry.dbSize) : 0;
              const knownSub = subMap?.get(lid) || null;
              const diskHit = diskCache.get(lid) || null;

              const diskUnchanged = Boolean(
                diskHit &&
                  diskHit.record?.days &&
                  ((diskHit.dbMtimeSec > 0 &&
                    diskHit.dbSize > 0 &&
                    mtimeSec > 0 &&
                    dbSize > 0 &&
                    diskHit.dbMtimeSec === mtimeSec &&
                    diskHit.dbSize === dbSize) ||
                    (dbSize === 0 && diskHit.lastModifiedSec > 0 && mtimeSec > 0 && diskHit.lastModifiedSec === mtimeSec) ||
                    (!diskHit.dbSize && diskHit.lastModifiedSec > 0 && mtimeSec > 0 && mtimeSec <= diskHit.lastModifiedSec))
              );

              const existingItem = byId.get(lid);
              if (existingItem) {
                if (mtimeSec > 0 && !existingItem.dbMtimeSec) existingItem.dbMtimeSec = mtimeSec;
                if (dbSize > 0 && !existingItem.dbSize) existingItem.dbSize = dbSize;
                const sameRpcMod = Boolean(
                  diskHit &&
                    diskHit.record?.days &&
                    existingItem.lastModifiedSec > 0 &&
                    diskHit.lastModifiedSec === existingItem.lastModifiedSec &&
                    (diskHit.stepCount > 0 || hasRealUsageRecord(diskHit.record))
                );
                if (existingItem.stepCount === 0 && (diskUnchanged || sameRpcMod)) {
                  existingItem.stepCount = Math.max(0, Number(diskHit.stepCount || diskHit.record?.stepCount || 0));
                  existingItem.diskUnchanged = true;
                }
                continue;
              }

              if (diskUnchanged) {
                const cleanDiskRec = sanitizeUsageRecord(lid, diskHit.record);
                const rawCachedPid = String(knownSub?.parentId || cleanDiskRec?.parentId || '').trim();
                const safeCachedPid = rawCachedPid && rawCachedPid.toLowerCase() !== lid ? rawCachedPid : '';
                const cachedItem = {
                  id: lid,
                  stepCount: Math.max(0, Number(diskHit.stepCount || cleanDiskRec?.stepCount || 0)),
                  lastModifiedSec: Number(diskHit.lastModifiedSec || mtimeSec),
                  createdSec: Number(diskHit.lastModifiedSec || mtimeSec),
                  ...(mtimeSec > 0 ? { dbMtimeSec: mtimeSec } : {}),
                  ...(dbSize > 0 ? { dbSize } : {}),
                  diskUnchanged: true,
                  subagent: Boolean(knownSub || cleanDiskRec?.subagent),
                  ...(safeCachedPid ? { parentId: safeCachedPid } : {}),
                  ...(knownSub?.workspace || cleanDiskRec?.workspace ? { workspace: knownSub?.workspace || cleanDiskRec?.workspace } : {}),
                  title: '',
                  status: '',
                };
                list.push(cachedItem);
                byId.set(lid, cachedItem);
              } else {
                coldCandidates.push({ lid, mtimeSec, dbSize, knownSub });
              }
            }
            coldCandidates.sort((a, b) => (b.mtimeSec || 0) - (a.mtimeSec || 0));
            for (let i = 0; i < coldCandidates.length; i += 1) {
              const { lid, mtimeSec, dbSize, knownSub } = coldCandidates[i];
              const isDormant = i >= LOCAL_COLD_WAKEUP_CAP;
              const localItem = {
                id: lid,
                stepCount: 0,
                lastModifiedSec: mtimeSec,
                createdSec: mtimeSec,
                ...(mtimeSec > 0 ? { dbMtimeSec: mtimeSec } : {}),
                ...(dbSize > 0 ? { dbSize } : {}),
                ...(isDormant ? { dormant: true } : {}),
                subagent: Boolean(knownSub),
                ...(knownSub?.parentId ? { parentId: knownSub.parentId } : {}),
                ...(knownSub?.workspace ? { workspace: knownSub.workspace } : {}),
                title: '',
                status: '',
              };
              list.push(localItem);
              byId.set(lid, localItem);
            }
          } catch {}
        }
        if (subMap && subMap.size > 0) {
          for (const item of list) {
            const info = subMap.get(item.id.toLowerCase());
            if (!info) continue;
            if (!item.subagent) item.subagent = true;
            if (!item.parentId && info.parentId) item.parentId = info.parentId;
            if (!item.workspace && info.workspace) item.workspace = info.workspace;
          }
        }
        list.sort((a, b) => (b.lastModifiedSec || 0) - (a.lastModifiedSec || 0));
      }

      const pack = { list, byId, scopeKey };
      if (!(this._backendSummariesCache instanceof Map)) {
        this._backendSummariesCache = new Map();
      }
      const finalBucketKey = makeBucketKey(scopeKey);
      this._backendSummariesCache.delete(finalBucketKey);
      this._backendSummariesCache.set(finalBucketKey, { pack, at: now });
      while (this._backendSummariesCache.size > 32) {
        this._backendSummariesCache.delete(this._backendSummariesCache.keys().next().value);
      }
      this._backendSummariesAt = now;
      return pack;
    } catch {
      return { list: [], byId: new Map(), scopeKey };
    }
  }

  _recordDiscoveredSubagents(parentId, traj, parentWorkspace = '', scopeKey = 'local') {
    const steps = traj?.trajectory?.steps;
    if (!Array.isArray(steps) || !GUID_RE.test(String(parentId || ''))) return;
    const pid = String(parentId).toLowerCase();
    const safeScope = normalizeUsageScopeKey(scopeKey) || 'local';
    if (!this._discoveredSubagentsByScope) this._discoveredSubagentsByScope = new Map();
    let scopeMap = this._discoveredSubagentsByScope.get(safeScope);
    if (!scopeMap) {
      scopeMap = new Map();
      this._discoveredSubagentsByScope.set(safeScope, scopeMap);
      while (this._discoveredSubagentsByScope.size > USAGE_CACHE_MAX_SCOPES) {
        this._discoveredSubagentsByScope.delete(this._discoveredSubagentsByScope.keys().next().value);
      }
    }
    const register = (rawChildId) => {
      const cid = String(rawChildId || '').toLowerCase();
      if (!GUID_RE.test(cid) || cid === pid) return;
      scopeMap.delete(cid);
      scopeMap.set(cid, { parentId: pid, workspace: String(parentWorkspace || '') });
      while (scopeMap.size > 512) {
        scopeMap.delete(scopeMap.keys().next().value);
      }
    };
    for (const s of steps) {
      if (s?.subagentId) register(s.subagentId);
      const inv = s?.invokeSubagent;
      if (!inv || typeof inv !== 'object') continue;
      register(inv.conversationId);
      if (Array.isArray(inv.results)) {
        for (const r of inv.results) register(r?.conversationId);
      }
    }
  }

  _resolveUsageCachePath() {
    if (typeof this._usageCacheFile === 'string' && this._usageCacheFile.trim()) {
      return path.resolve(this._usageCacheFile.trim());
    }
    return resolveUsageCachePath(this._usageCachePathOpt);
  }

  _loadUsageDiskCache() {
    if (this._usageDiskCache instanceof Map) return this._usageDiskCache;
    const scopesMap = new Map();
    const cacheFile = this._resolveUsageCachePath();
    let healedAny = false;
    const parseScopeEntries = (obj) => {
      const m = new Map();
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return m;
      for (const [k, v] of Object.entries(obj)) {
        if (m.size >= USAGE_CACHE_MAX_PER_SCOPE) break;
        const sc = Number(v?.stepCount || 0);
        const lm = Number(v?.lastModifiedSec || 0);
        const dbMtimeSec = Number(v?.dbMtimeSec || 0);
        const dbSize = Number(v?.dbSize || 0);
        if (
          GUID_RE.test(k) &&
          v &&
          v.record?.days &&
          lm > 0 &&
          (sc > 0 || (dbMtimeSec > 0 && dbSize > 0) || hasRealUsageRecord(v.record))
        ) {
          const clean = sanitizeUsageRecord(k, v.record);
          if (clean !== v.record) healedAny = true;
          m.set(k.toLowerCase(), {
            stepCount: Math.max(0, sc),
            lastModifiedSec: lm,
            ...(dbMtimeSec > 0 ? { dbMtimeSec } : {}),
            ...(dbSize > 0 ? { dbSize } : {}),
            record: clean,
          });
        }
      }
      return m;
    };
    try {
      const dir = path.dirname(cacheFile);
      if (fs.existsSync(cacheFile)) {
        const dirStat = fs.lstatSync(dir);
        const lst = fs.lstatSync(cacheFile);
        if (
          !dirStat.isSymbolicLink() &&
          dirStat.isDirectory() &&
          !lst.isSymbolicLink() &&
          lst.isFile() &&
          lst.size > 0 &&
          lst.size <= USAGE_CACHE_MAX_BYTES
        ) {
          const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            if (raw.version === 2 && raw.scopes && typeof raw.scopes === 'object' && !Array.isArray(raw.scopes)) {
              for (const [rawScope, bucketObj] of Object.entries(raw.scopes)) {
                if (scopesMap.size >= USAGE_CACHE_MAX_SCOPES) break;
                const sc = normalizeUsageScopeKey(rawScope);
                if (!sc) continue;
                const parsedBucket = parseScopeEntries(bucketObj);
                if (parsedBucket.size > 0) scopesMap.set(sc, parsedBucket);
              }
            } else {
              const localBucket = parseScopeEntries(raw);
              if (localBucket.size > 0) scopesMap.set('local', localBucket);
            }
          }
        }
      }
    } catch {}
    this._usageDiskCache = scopesMap;
    if (healedAny) {
      this._usageCacheDirty = true;
      if (!this._usageCacheTimer) {
        this._usageCacheTimer = setTimeout(() => {
          this._usageCacheTimer = null;
          this._flushUsageDiskCache();
        }, 1500);
        this._usageCacheTimer.unref?.();
      }
    }
    return scopesMap;
  }

  _getUsageDiskCacheScope(scopeKey = 'local', create = false) {
    const safeScope = normalizeUsageScopeKey(scopeKey) || 'local';
    const scopesMap = this._loadUsageDiskCache();
    let bucket = scopesMap.get(safeScope);
    if (!bucket && create) {
      bucket = new Map();
      scopesMap.set(safeScope, bucket);
      while (scopesMap.size > USAGE_CACHE_MAX_SCOPES) {
        const oldestKey = scopesMap.keys().next().value;
        if (oldestKey === safeScope) break;
        scopesMap.delete(oldestKey);
      }
    }
    return bucket || new Map();
  }

  _putUsageDiskCache(id, stepCount, lastModifiedSec, record, scopeKey = 'local', diskMeta = null) {
    if (!id || !GUID_RE.test(id) || !record?.days) return;
    const cleanRec = sanitizeUsageRecord(id, record);
    const sc = Math.max(0, Number(stepCount || cleanRec.stepCount || 0));
    const lm = Math.max(0, Number(lastModifiedSec || cleanRec.lastModifiedSec || 0));
    const dbMtimeSec = Math.max(0, Number(diskMeta?.dbMtimeSec || cleanRec.dbMtimeSec || 0));
    const dbSize = Math.max(0, Number(diskMeta?.dbSize || cleanRec.dbSize || 0));
    if (lm <= 0 || (sc <= 0 && !(dbMtimeSec > 0 && dbSize > 0) && !hasRealUsageRecord(cleanRec))) return;
    const safeScope = normalizeUsageScopeKey(scopeKey) || 'local';
    const bucket = this._getUsageDiskCacheScope(safeScope, true);
    const key = id.toLowerCase();
    const existing = bucket.get(key);
    if (existing && hasRealUsageRecord(existing.record) && !hasRealUsageRecord(cleanRec)) {
      const cleanExisting = sanitizeUsageRecord(id, existing.record);
      if (
        cleanExisting !== existing.record ||
        (dbMtimeSec > 0 && existing.dbMtimeSec !== dbMtimeSec) ||
        (dbSize > 0 && existing.dbSize !== dbSize)
      ) {
        bucket.set(key, {
          ...existing,
          ...(dbMtimeSec > 0 ? { dbMtimeSec } : {}),
          ...(dbSize > 0 ? { dbSize } : {}),
          record: cleanExisting,
        });
        this._usageCacheDirty = true;
      }
      return;
    }
    const nextRecord =
      dbMtimeSec > 0 || dbSize > 0
        ? { ...cleanRec, ...(dbMtimeSec > 0 ? { dbMtimeSec } : {}), ...(dbSize > 0 ? { dbSize } : {}) }
        : cleanRec;
    bucket.set(key, {
      stepCount: sc,
      lastModifiedSec: lm,
      ...(dbMtimeSec > 0 ? { dbMtimeSec } : existing?.dbMtimeSec > 0 ? { dbMtimeSec: existing.dbMtimeSec } : {}),
      ...(dbSize > 0 ? { dbSize } : existing?.dbSize > 0 ? { dbSize: existing.dbSize } : {}),
      record: nextRecord,
    });
    this._usageCacheDirty = true;
    if (!this._usageCacheTimer) {
      this._usageCacheTimer = setTimeout(() => {
        this._usageCacheTimer = null;
        this._flushUsageDiskCache();
      }, 1500);
      this._usageCacheTimer.unref?.();
    }
  }

  _flushUsageDiskCache() {
    if (this._usageCacheTimer) {
      clearTimeout(this._usageCacheTimer);
      this._usageCacheTimer = null;
    }
    if (!this._usageCacheDirty || !(this._usageDiskCache instanceof Map)) return;
    this._usageCacheDirty = false;
    try {
      const cacheFile = this._resolveUsageCachePath();
      const dir = path.dirname(cacheFile);
      assertNotSymlinkSync(cacheFile, 'usage cache file');
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      }
      assertNotSymlinkSync(dir, 'usage cache directory');

      const normalizedScopes = [];
      let totalCount = 0;
      for (const [rawScope, bucket] of this._usageDiskCache.entries()) {
        const sc = normalizeUsageScopeKey(rawScope);
        if (!sc || !(bucket instanceof Map) || bucket.size === 0) continue;
        let entries = Array.from(bucket.entries());
        entries.sort((a, b) => (b[1].lastModifiedSec || 0) - (a[1].lastModifiedSec || 0));
        if (entries.length > USAGE_CACHE_MAX_PER_SCOPE) {
          entries = entries.slice(0, USAGE_CACHE_MAX_PER_SCOPE);
          this._usageDiskCache.set(sc, new Map(entries));
        }
        const newestSec = entries[0]?.[1]?.lastModifiedSec || 0;
        normalizedScopes.push({ scope: sc, entries, newestSec });
        totalCount += entries.length;
      }
      normalizedScopes.sort((a, b) => b.newestSec - a.newestSec);
      if (normalizedScopes.length > USAGE_CACHE_MAX_SCOPES) {
        normalizedScopes.length = USAGE_CACHE_MAX_SCOPES;
      }

      if (totalCount > USAGE_CACHE_MAX_TOTAL_RECORDS) {
        const allItems = [];
        for (const s of normalizedScopes) {
          for (const [k, v] of s.entries) allItems.push({ scope: s.scope, key: k, val: v });
        }
        allItems.sort((a, b) => (b.val.lastModifiedSec || 0) - (a.val.lastModifiedSec || 0));
        const kept = allItems.slice(0, USAGE_CACHE_MAX_TOTAL_RECORDS);
        const byScope = new Map();
        for (const it of kept) {
          let arr = byScope.get(it.scope);
          if (!arr) {
            arr = [];
            byScope.set(it.scope, arr);
          }
          arr.push([it.key, it.val]);
        }
        normalizedScopes.length = 0;
        for (const [sc, entries] of byScope.entries()) {
          normalizedScopes.push({ scope: sc, entries, newestSec: entries[0]?.[1]?.lastModifiedSec || 0 });
        }
      }

      normalizedScopes.sort((a, b) => (b.newestSec || 0) - (a.newestSec || 0));
      const buildPayload = () => {
        const scopesObj = Object.create(null);
        for (const s of normalizedScopes) {
          if (!s.entries.length) continue;
          const bucketObj = Object.create(null);
          for (const [k, v] of s.entries) bucketObj[k] = v;
          scopesObj[s.scope] = bucketObj;
        }
        return JSON.stringify({ version: 2, scopes: scopesObj });
      };
      let serialized = buildPayload();
      while (Buffer.byteLength(serialized, 'utf8') > USAGE_CACHE_MAX_BYTES) {
        let trimmed = false;
        for (const s of normalizedScopes) {
          if (s.entries.length > 1) {
            s.entries = s.entries.slice(0, Math.max(1, Math.floor(s.entries.length * 0.8)));
            trimmed = true;
          }
        }
        if (!trimmed) {
          for (let i = normalizedScopes.length - 1; i >= 0; i--) {
            if (normalizedScopes[i].entries.length > 0) {
              normalizedScopes[i].entries.pop();
              trimmed = true;
              break;
            }
          }
        }
        if (!trimmed) break;
        serialized = buildPayload();
      }
      if (Buffer.byteLength(serialized, 'utf8') <= USAGE_CACHE_MAX_BYTES) {
        writeFileAtomicSync(cacheFile, serialized, { mode: 0o600 });
      }
    } catch {}
  }

  async fetchUsageRollupBatch(rawItems, opts = {}) {
    const usageCore = require(path.join(this.rootDir, 'usage-core.js'));
    const entry = opts?.entry || null;
    const action = opts?.action || 'fetch-batch';
    const wantSummaries = action === 'list-summaries' || Boolean(opts?.includeSummaries);
    let scopeKey = resolveUsageScopeKey({
      explicitScopeKey: opts?.scopeKey || '',
      entry,
      items: Array.isArray(rawItems) ? rawItems : null,
    });
    const routeState = { daemon: this, preferredEntry: entry, scopeKey };

    return RPC_ROUTE_STORAGE.run(routeState, async () => {
      const hasEntrySession = Boolean(entry && entry.session && !entry.session.closed);
      const entryScopeVerified = Boolean(entry && entry._usageScopeVerified === true);
      let client =
        hasEntrySession && (scopeKey !== 'local' || !entryScopeVerified)
          ? this._createScopedRendererClient(entry, scopeKey, { strictEntry: !entryScopeVerified })
          : await this.ensureLsClient();

      const summaryTtlMs = action === 'list-summaries' ? 4000 : 15000;
      const backendPack = await this._fetchBackendTrajectorySummaries(
        client,
        usageCore,
        opts?.refresh === true,
        { entry, scopeKey, ttlMs: summaryTtlMs }
      );
      const resolvedScope = normalizeUsageScopeKey(backendPack?.scopeKey || '') || scopeKey;
      if (resolvedScope !== scopeKey) {
        scopeKey = resolvedScope;
        routeState.scopeKey = scopeKey;
        if (scopeKey !== 'local' && hasEntrySession && client?.server?.scopeKey !== scopeKey) {
          client = this._createScopedRendererClient(entry, scopeKey);
        }
      }
      const allowDiskCache = !(hasEntrySession && scopeKey === 'local' && entry?._usageScopeVerified !== true);
      const diskCache = allowDiskCache ? this._getUsageDiskCacheScope(scopeKey, false) : new Map();

      if (action === 'list-summaries') {
        const cachedRecords = [];
        const presentIds = new Set();
        for (const s of backendPack.list) {
          const sid = String(s?.id || '').trim();
          if (!sid) continue;
          const lowerId = sid.toLowerCase();
          presentIds.add(lowerId);
          const hit = diskCache.get(lowerId);
          if (hit?.record?.days) {
            cachedRecords.push({ id: sid, mode: 'full', record: sanitizeUsageRecord(sid, hit.record) });
          }
        }
        for (const [key, hit] of diskCache.entries()) {
          if (presentIds.has(key)) continue;
          if (hit?.record?.days && hasRealUsageRecord(hit.record)) {
            const cleanArchived = sanitizeUsageRecord(hit.record.cascadeId || key, hit.record);
            cachedRecords.push({ id: cleanArchived.cascadeId || key, mode: 'full', archived: true, record: cleanArchived });
          }
        }
        return { ok: true, scopeKey, records: cachedRecords, summaries: backendPack.list };
      }

      const list = Array.isArray(rawItems) ? rawItems.slice(0, 16) : [];
      if (list.length === 0) {
        return wantSummaries
          ? { ok: true, scopeKey, records: [], summaries: backendPack.list }
          : { ok: true, scopeKey, records: [] };
      }

      const records = [];
      for (const item of list) {
        const id = String(item?.id || '');
        if (!GUID_RE.test(id)) continue;
        const backendSum = backendPack.byId.get(id.toLowerCase()) || null;
        const stepCount = Math.max(0, Number(item.stepCount || backendSum?.stepCount || 0));
        const lastModifiedSec = Math.max(0, Number(item.lastModifiedSec || backendSum?.lastModifiedSec || 0));
        const createdSec = Math.max(0, Number(item.createdSec || backendSum?.createdSec || lastModifiedSec || 0));
        const itemDbMtimeSec = Math.max(0, Number(item.dbMtimeSec || backendSum?.dbMtimeSec || 0));
        const itemDbSize = Math.max(0, Number(item.dbSize || backendSum?.dbSize || 0));
        const diskMeta = itemDbMtimeSec > 0 || itemDbSize > 0 ? { dbMtimeSec: itemDbMtimeSec, dbSize: itemDbSize } : null;
        const lowId = id.toLowerCase();
        const rawItemPid = String(item.parentId || '').trim();
        const rawItemRid = String(item.rootId || '').trim();
        const itemSelfPoison = Boolean(
          (rawItemPid && rawItemPid.toLowerCase() === lowId) ||
            (!rawItemPid && rawItemRid && rawItemRid.toLowerCase() === lowId)
        );
        const rawPid = String((itemSelfPoison ? '' : rawItemPid) || backendSum?.parentId || '').trim();
        const parentId = rawPid && rawPid.toLowerCase() !== lowId ? rawPid : '';
        const rawRid = String((itemSelfPoison ? '' : rawItemRid) || backendSum?.rootId || '').trim();
        const rootId = rawRid && rawRid.toLowerCase() !== lowId ? rawRid : '';
        const subagent = Boolean((itemSelfPoison ? false : item.subagent) || backendSum?.subagent || parentId || rootId);
        const workspace = String(item.workspace || backendSum?.workspace || '');
        const workspaces = Array.isArray(item.workspaces) && item.workspaces.length
          ? item.workspaces
          : backendSum?.workspaces || [];
        const rawGmOffset = Math.max(0, Math.floor(Number(item.gmOffset || 0)));
        const diskHit = diskCache.get(lowId) || null;
        if (!opts?.force && diskHit && diskHit.record?.days) {
          const hitByStepAndMtime =
            stepCount > 0 && lastModifiedSec > 0 && diskHit.stepCount === stepCount && diskHit.lastModifiedSec === lastModifiedSec;
          const hitByDbFingerprint =
            itemDbMtimeSec > 0 && itemDbSize > 0 && diskHit.dbMtimeSec === itemDbMtimeSec && diskHit.dbSize === itemDbSize;
          const hitByLegacyZeroStep =
            stepCount === 0 &&
            lastModifiedSec > 0 &&
            diskHit.lastModifiedSec === lastModifiedSec &&
            (diskHit.stepCount > 0 || hasRealUsageRecord(diskHit.record));
          if (hitByStepAndMtime || hitByDbFingerprint || hitByLegacyZeroStep) {
            const cleanHitRec = sanitizeUsageRecord(id, diskHit.record);
            records.push({
              id,
              mode: 'full',
              subagent: Boolean(cleanHitRec.subagent || subagent),
              ...(parentId ? { parentId } : {}),
              ...(workspace ? { workspace } : {}),
              record: cleanHitRec,
            });
            continue;
          }
        }
        const diskStepRewound = Boolean(diskHit && stepCount > 0 && diskHit.stepCount > 0 && stepCount < diskHit.stepCount);
        const diskGmMismatch = Boolean(
          rawGmOffset > 0 && diskHit?.record?.days && Number(diskHit.record.gmCount) !== rawGmOffset
        );
        const gmOffset = diskStepRewound || diskGmMismatch ? 0 : rawGmOffset;
        const wsMeta = workspaces.map((uri) => ({ workspaceFolderAbsoluteUri: uri }));
        const summaryStub = {
          stepCount,
          lastModifiedTime: lastModifiedSec > 0 ? { seconds: lastModifiedSec } : undefined,
          createdTime: createdSec > 0 ? { seconds: createdSec } : undefined,
          ...(parentId ? { parentConversationId: parentId, parentId } : {}),
          ...(rootId ? { rootConversationId: rootId, rootId } : {}),
          ...(wsMeta.length ? { workspaces: wsMeta } : {}),
          trajectoryMetadata: {
            ...(subagent ? { nestingDepth: 1 } : {}),
            ...(parentId ? { parentConversationId: parentId } : {}),
            ...(rootId ? { rootConversationId: rootId } : {}),
            ...(wsMeta.length ? { workspaces: wsMeta } : {}),
          },
        };
        try {
          if (
            (client?.server?.mode === 'renderer-proxy' || !client?.call) &&
            (typeof client?.generatorMetadata === 'function' || typeof client?.trajectory === 'function')
          ) {
            let fullTraj = null;
            if (typeof client.generatorMetadata === 'function') {
              try {
                fullTraj = await client.generatorMetadata(id, gmOffset, {
                  force: Boolean(opts?.force),
                  summary: summaryStub,
                });
              } catch {
                fullTraj = null;
              }
            }
            if (!fullTraj && typeof client.trajectory === 'function') {
              fullTraj = await client.trajectory(id, { force: Boolean(opts?.force), summary: summaryStub });
            }
            if (!fullTraj) {
              throw new Error('Antigravity renderer telemetry channel unavailable');
            }
            let alreadyDelta =
              gmOffset > 0 &&
              Boolean(fullTraj?.isDelta === true || Number(fullTraj?.generatorMetadataOffset) === gmOffset);
            let rewoundToCold = false;
            const trajTotalGm = Number(fullTraj?.numTotalGeneratorMetadata);
            const trajTotalSteps = Number(fullTraj?.numTotalSteps);
            const deltaGmRewound =
              Array.isArray(fullTraj?.trajectory?.generatorMetadata) &&
              fullTraj.trajectory.generatorMetadata.length === 0 &&
              Number.isFinite(trajTotalGm) &&
              ((trajTotalGm > 0 && trajTotalGm < gmOffset) ||
                (trajTotalGm === 0 && !(trajTotalSteps > 1) && !(stepCount > 1) && !(diskHit?.stepCount > 1)));
            const deltaStepsRewound =
              Number.isFinite(trajTotalSteps) &&
              trajTotalSteps > 0 &&
              ((stepCount > 0 && trajTotalSteps < stepCount) ||
                (diskHit?.stepCount > 0 && trajTotalSteps < diskHit.stepCount));
            if (alreadyDelta && (deltaGmRewound || deltaStepsRewound)) {
              let coldTraj = null;
              if (typeof client.generatorMetadata === 'function') {
                try {
                  coldTraj = await client.generatorMetadata(id, 0, { force: true, summary: summaryStub });
                } catch {
                  coldTraj = null;
                }
              }
              if (!coldTraj && typeof client.trajectory === 'function') {
                coldTraj = await client.trajectory(id, { force: true, summary: summaryStub });
              }
              if (coldTraj) {
                fullTraj = coldTraj;
                alreadyDelta = false;
                rewoundToCold = true;
              }
            }
            this._recordDiscoveredSubagents(id, fullTraj, workspace, scopeKey);
            const allSteps = Array.isArray(fullTraj?.trajectory?.steps) ? fullTraj.trajectory.steps : [];
            const allGms = Array.isArray(fullTraj?.trajectory?.generatorMetadata) ? fullTraj.trajectory.generatorMetadata : [];
            const realStepCount = Math.max(stepCount, Number(fullTraj?.numTotalSteps || 0), allSteps.length);
            const totalGm = alreadyDelta
              ? Math.max(gmOffset + allGms.length, Number(fullTraj?.numTotalGeneratorMetadata || 0))
              : Math.max(Number(fullTraj?.numTotalGeneratorMetadata || 0), allGms.length);
            const getGmCreatedAt = (gm) =>
              (gm?.chatModel || gm?.metadata?.value)?.chatStartMetadata?.createdAt || '';
            const firstStepTs =
              allSteps.find((s) => s?.metadata?.createdAt)?.metadata?.createdAt ||
              (() => {
                for (let i = 0; i < allGms.length; i += 1) {
                  const ts = getGmCreatedAt(allGms[i]);
                  if (ts) return ts;
                }
                return '';
              })();
            const lastStepObj = [...allSteps].reverse().find((s) => s?.metadata?.completedAt || s?.metadata?.createdAt);
            const lastEntryTs =
              (lastStepObj ? lastStepObj.metadata.completedAt || lastStepObj.metadata.createdAt : '') ||
              (() => {
                for (let i = allGms.length - 1; i >= 0; i -= 1) {
                  const ts = getGmCreatedAt(allGms[i]);
                  if (ts) return ts;
                }
                return '';
              })();
            const realLastModSec =
              lastModifiedSec ||
              (lastEntryTs ? Math.floor((Date.parse(lastEntryTs) || 0) / 1000) : 0);
            const realCreatedSec =
              (firstStepTs ? Math.floor((Date.parse(firstStepTs) || 0) / 1000) : 0) || createdSec || realLastModSec;
            const enrichedStub = {
              ...summaryStub,
              stepCount: realStepCount,
              ...(realLastModSec > 0 ? { lastModifiedTime: { seconds: realLastModSec } } : {}),
              ...(realCreatedSec > 0 ? { createdTime: { seconds: realCreatedSec } } : {}),
            };
            if (!rewoundToCold && gmOffset > 0 && (alreadyDelta || totalGm >= gmOffset)) {
              const deltaItems = alreadyDelta ? allGms : allGms.slice(gmOffset);
              const deltaRec = usageCore.analyzeTrajectoryForUsage(
                {
                  ...fullTraj,
                  numTotalSteps: realStepCount,
                  numTotalGeneratorMetadata: totalGm,
                  trajectory: { ...(fullTraj?.trajectory || {}), cascadeId: id, steps: allSteps, generatorMetadata: deltaItems },
                },
                enrichedStub,
                id
              );
              if (workspace && deltaRec && typeof deltaRec === 'object' && !deltaRec.workspace) deltaRec.workspace = workspace;
              if (parentId && deltaRec && typeof deltaRec === 'object' && !deltaRec.parentId) deltaRec.parentId = parentId;
              if (
                allowDiskCache &&
                diskHit?.record?.days &&
                Number(diskHit.record.gmCount) === gmOffset &&
                typeof usageCore.mergeUsageRecordDelta === 'function'
              ) {
                const effSteps = Math.max(stepCount, realStepCount);
                const effModSec = Math.max(lastModifiedSec, realLastModSec);
                const merged = usageCore.mergeUsageRecordDelta(sanitizeUsageRecord(id, diskHit.record), deltaRec, {
                  cascadeId: id,
                  stepCount: effSteps,
                  lastModifiedSec: effModSec,
                  gmCount: totalGm,
                  subagent,
                  workspace,
                  parentId,
                });
                this._putUsageDiskCache(id, effSteps, effModSec, merged, scopeKey, diskMeta);
              }
              records.push({
                id,
                mode: 'delta',
                gmCount: totalGm,
                stepCount: realStepCount,
                lastModifiedSec: realLastModSec,
                subagent,
                ...(parentId ? { parentId } : {}),
                ...(workspace ? { workspace } : {}),
                delta: deltaRec,
              });
            } else {
              const fullRec = usageCore.analyzeTrajectoryForUsage(fullTraj, enrichedStub, id);
              if (workspace && fullRec && typeof fullRec === 'object' && !fullRec.workspace) fullRec.workspace = workspace;
              if (parentId && fullRec && typeof fullRec === 'object' && !fullRec.parentId) fullRec.parentId = parentId;
              if (diskMeta?.dbMtimeSec > 0 && fullRec && typeof fullRec === 'object') fullRec.dbMtimeSec = diskMeta.dbMtimeSec;
              if (diskMeta?.dbSize > 0 && fullRec && typeof fullRec === 'object') fullRec.dbSize = diskMeta.dbSize;
              if (allowDiskCache) {
                this._putUsageDiskCache(
                  id,
                  Math.max(stepCount, realStepCount),
                  Math.max(lastModifiedSec, realLastModSec),
                  fullRec,
                  scopeKey,
                  diskMeta
                );
              }
              records.push({
                id,
                mode: 'full',
                subagent,
                ...(parentId ? { parentId } : {}),
                ...(workspace ? { workspace } : {}),
                record: fullRec,
              });
            }
          } else if (gmOffset > 0) {
            const deltaItems = [];
            let curOffset = gmOffset;
            let totalGm = null;
            while (true) {
              const page = await client.call('GetCascadeTrajectoryGeneratorMetadata', {
                cascadeId: id,
                generatorMetadataOffset: curOffset,
                includeMessages: false,
              });
              const chunk = page?.generatorMetadata || page?.generatorMetadatas || [];
              if (page?.numTotalGeneratorMetadata !== undefined && page?.numTotalGeneratorMetadata !== null) {
                const pageTotalGm = Number(page.numTotalGeneratorMetadata);
                if (pageTotalGm > 0 || !(Number(page?.numTotalSteps) > 1 || stepCount > 1 || diskHit?.stepCount > 1)) {
                  totalGm = pageTotalGm;
                }
              }
              if (!chunk.length) break;
              deltaItems.push(...chunk);
              curOffset += chunk.length;
              if (totalGm !== null && curOffset >= totalGm) break;
            }
            if (totalGm !== null && totalGm < gmOffset) {
              const fullMeta = await this._fetchFullGeneratorMetadata(client, id);
              const realStepCount = Math.max(stepCount, Number(fullMeta?.numTotalSteps || 0));
              const fullRec = usageCore.analyzeTrajectoryForUsage(fullMeta, { ...summaryStub, stepCount: realStepCount }, id);
              if (workspace && fullRec && typeof fullRec === 'object' && !fullRec.workspace) fullRec.workspace = workspace;
              if (parentId && fullRec && typeof fullRec === 'object' && !fullRec.parentId) fullRec.parentId = parentId;
              if (diskMeta?.dbMtimeSec > 0 && fullRec && typeof fullRec === 'object') fullRec.dbMtimeSec = diskMeta.dbMtimeSec;
              if (diskMeta?.dbSize > 0 && fullRec && typeof fullRec === 'object') fullRec.dbSize = diskMeta.dbSize;
              if (allowDiskCache) this._putUsageDiskCache(id, realStepCount, lastModifiedSec, fullRec, scopeKey, diskMeta);
              records.push({
                id,
                mode: 'full',
                subagent,
                ...(parentId ? { parentId } : {}),
                ...(workspace ? { workspace } : {}),
                record: fullRec,
              });
            } else {
              const nextGmCount = totalGm !== null ? Math.max(gmOffset + deltaItems.length, totalGm) : gmOffset + deltaItems.length;
              const deltaSummary = {
                stepCount,
                lastModifiedTime: lastModifiedSec > 0 ? { seconds: lastModifiedSec } : { seconds: Math.floor(Date.now() / 1000) },
                createdTime: lastModifiedSec > 0 ? { seconds: lastModifiedSec } : undefined,
                ...(parentId ? { parentConversationId: parentId, parentId } : {}),
                ...(rootId ? { rootConversationId: rootId, rootId } : {}),
                ...(wsMeta.length ? { workspaces: wsMeta } : {}),
                trajectoryMetadata: {
                  ...(subagent ? { nestingDepth: 1 } : {}),
                  ...(parentId ? { parentConversationId: parentId } : {}),
                  ...(rootId ? { rootConversationId: rootId } : {}),
                  ...(wsMeta.length ? { workspaces: wsMeta } : {}),
                },
              };
              const deltaRec = usageCore.analyzeTrajectoryForUsage(
                { numTotalSteps: stepCount, numTotalGeneratorMetadata: nextGmCount, trajectory: { cascadeId: id, steps: [], generatorMetadata: deltaItems } },
                deltaSummary,
                id
              );
              if (workspace && deltaRec && typeof deltaRec === 'object' && !deltaRec.workspace) deltaRec.workspace = workspace;
              if (parentId && deltaRec && typeof deltaRec === 'object' && !deltaRec.parentId) deltaRec.parentId = parentId;
              if (
                allowDiskCache &&
                diskHit?.record?.days &&
                Number(diskHit.record.gmCount) === gmOffset &&
                typeof usageCore.mergeUsageRecordDelta === 'function'
              ) {
                const merged = usageCore.mergeUsageRecordDelta(sanitizeUsageRecord(id, diskHit.record), deltaRec, {
                  cascadeId: id,
                  stepCount,
                  lastModifiedSec,
                  gmCount: nextGmCount,
                  subagent,
                  workspace,
                  parentId,
                });
                this._putUsageDiskCache(id, stepCount, lastModifiedSec, merged, scopeKey, diskMeta);
              }
              records.push({
                id,
                mode: 'delta',
                gmCount: nextGmCount,
                stepCount,
                lastModifiedSec,
                subagent,
                ...(parentId ? { parentId } : {}),
                ...(workspace ? { workspace } : {}),
                delta: deltaRec,
              });
            }
          } else {
            const fullMeta = await this._fetchFullGeneratorMetadata(client, id);
            const realStepCount = Math.max(stepCount, Number(fullMeta?.numTotalSteps || 0));
            const fullRec = usageCore.analyzeTrajectoryForUsage(fullMeta, { ...summaryStub, stepCount: realStepCount }, id);
            if (workspace && fullRec && typeof fullRec === 'object' && !fullRec.workspace) fullRec.workspace = workspace;
            if (parentId && fullRec && typeof fullRec === 'object' && !fullRec.parentId) fullRec.parentId = parentId;
            if (diskMeta?.dbMtimeSec > 0 && fullRec && typeof fullRec === 'object') fullRec.dbMtimeSec = diskMeta.dbMtimeSec;
            if (diskMeta?.dbSize > 0 && fullRec && typeof fullRec === 'object') fullRec.dbSize = diskMeta.dbSize;
            if (allowDiskCache) this._putUsageDiskCache(id, realStepCount, lastModifiedSec, fullRec, scopeKey, diskMeta);
            records.push({
              id,
              mode: 'full',
              subagent,
              ...(parentId ? { parentId } : {}),
              ...(workspace ? { workspace } : {}),
              record: fullRec,
            });
          }
        } catch (err) {
          records.push({ id, mode: 'error', error: sanitizeSecretText(err?.message || 'fetch failed') });
        }
      }
      return wantSummaries
        ? { ok: true, scopeKey, records, summaries: backendPack.list }
        : { ok: true, scopeKey, records };
    });
  }

  // ── Config Mutation, Frame Context Trust & Broadcast ───────────────────────
  updateConfigBatch(entriesObj) {
    if (!entriesObj || typeof entriesObj !== 'object' || Array.isArray(entriesObj)) return false;
    const validPatch = {};
    let count = 0;
    for (const [k, v] of Object.entries(entriesObj)) {
      if (this.cdp.validateConfigEntry(k, v)) {
        validPatch[k] = v;
        count += 1;
      }
    }
    if (count === 0) return false;
    const cfgPath = path.join(this.rootDir, 'config.json');
    const current = this.cdp.readConfig();
    const expandedPatch =
      typeof this.cdp.reconcileConfigAliases === 'function' ? this.cdp.reconcileConfigAliases(validPatch) : validPatch;
    const next = { ...current, ...expandedPatch };
    this._selfConfigWriteUntil = Date.now() + 650;
    writeFileAtomicSync(cfgPath, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
    this.cdp?.invalidateConfigCache?.();
    this._configSeq += 1;
    return true;
  }

  updateConfigSetting(key, value) {
    return this.updateConfigBatch({ [key]: value });
  }

  _runEntryExclusive(entry, fn) {
    if (!entry) return Promise.resolve();
    const prev = entry._opChain || Promise.resolve();
    const next = prev.then(() => fn(), () => fn());
    entry._opChain = next.catch(() => {});
    return next;
  }

  _findCurrentMainDefaultContextId(entry) {
    if (!entry?.contextFrames || !entry.mainFrameId) return null;
    let found = null;
    for (const [id, meta] of entry.contextFrames.entries()) {
      if (
        meta &&
        meta.isDefault === true &&
        meta.type === 'default' &&
        meta.frameId === entry.mainFrameId &&
        (typeof meta.docGen !== 'number' || meta.docGen === entry.docGen)
      ) {
        found = id;
      }
    }
    return found;
  }

  _markHostDomVerified(entry, expectedDocGen, ok) {
    if (!entry || expectedDocGen !== entry.docGen) return;
    if (ok) {
      entry.hostDomVerified = true;
      entry.verifiedDocGen = expectedDocGen;
      entry.hostContextId = this._findCurrentMainDefaultContextId(entry);
    } else {
      entry.hostDomVerified = false;
      entry.verifiedDocGen = -1;
      entry.hostContextId = null;
    }
  }

  _hasMainDefaultContext(entry) {
    if (!entry?.mainFrameId || !(entry.contextFrames instanceof Map)) return false;
    for (const meta of entry.contextFrames.values()) {
      if (
        meta &&
        meta.isDefault === true &&
        (!meta.type || meta.type === 'default') &&
        meta.frameId === entry.mainFrameId
      ) {
        return true;
      }
    }
    return false;
  }

  async _ensureMainFrameId(entry, timeoutMs = 4000, retries = 0) {
    if (!entry || entry.session?.closed) return null;
    if (typeof entry.mainFrameId === 'string' && entry.mainFrameId) return entry.mainFrameId;
    if (entry._mainFrameInFlight) return entry._mainFrameInFlight;
    const maxAttempts = Math.max(1, (Number(retries) | 0) + 1);
    const task = (async () => {
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        if (entry.session?.closed) return null;
        if (typeof entry.mainFrameId === 'string' && entry.mainFrameId) return entry.mainFrameId;
        const ft = await entry.session.send('Page.getFrameTree', {}, timeoutMs).catch(() => null);
        const topFrameId = ft?.frameTree?.frame?.id;
        if (typeof topFrameId === 'string' && topFrameId) {
          entry.mainFrameId = topFrameId;
          entry.hasFrameTree = true;
          if (entry.hostDomVerified === true && entry.hostContextId == null) {
            entry.hostContextId = this._findCurrentMainDefaultContextId(entry);
          }
          return topFrameId;
        }
      }
      return typeof entry.mainFrameId === 'string' && entry.mainFrameId ? entry.mainFrameId : null;
    })();
    entry._mainFrameInFlight = task;
    try {
      return await task;
    } finally {
      if (entry._mainFrameInFlight === task) {
        entry._mainFrameInFlight = null;
      }
    }
  }

  _isTrustedMainFrameBindingCall(entry, executionContextId) {
    if (!entry) return false;
    const hasCtxId = typeof executionContextId === 'number';
    const contexts = entry.contextFrames instanceof Map ? entry.contextFrames : null;
    const meta = hasCtxId && contexts ? contexts.get(executionContextId) : null;

    if (meta) {
      if (meta.isDefault !== true) return false;
      if (meta.type && meta.type !== 'default') return false;
      if (!entry.mainFrameId || !meta.frameId || meta.frameId !== entry.mainFrameId) {
        return false;
      }
      return true;
    }

    if (entry.hasFrameTree || entry.mainFrameId) {
      return false;
    }
    if (contexts && contexts.size > 0) {
      return false;
    }
    if (hasCtxId) {
      return false;
    }
    if (!isAutomatedTestRuntime()) {
      return false;
    }
    return true;
  }

  async broadcastConfigRefresh() {
    this._broadcastPending = true;
    if (this._broadcastRunning) {
      return new Promise((resolve) => {
        this._broadcastWaiters.push(resolve);
      });
    }

    this._broadcastRunning = true;
    try {
      while (this._broadcastPending) {
        this._broadcastPending = false;
        const snapSeq = this._configSeq;
        const activeItems = [...this.sessions.values()].filter((item) => item && !item.session.closed);
        const perEntryAck = new Map();
        for (const item of activeItems) {
          const entryAck = Number.isSafeInteger(item.pendingAckEpoch) && item.pendingAckEpoch > 0 ? item.pendingAckEpoch : 0;
          item.pendingAckEpoch = 0;
          perEntryAck.set(item, entryAck);
        }

        const restoreAllAcks = () => {
          for (const [item, ack] of perEntryAck.entries()) {
            if (ack > 0) {
              item.pendingAckEpoch = Math.max(Number(item.pendingAckEpoch || 0), ack);
            }
          }
        };

        const preCfg = typeof this.cdp.readConfig === 'function' ? this.cdp.readConfig() : {};
        const preOmniEnabled = this._isOmniEnabled(preCfg);
        if (preOmniEnabled) {
          await this.ensureOmniServer().catch(() => null);
          if (this._configSeq !== snapSeq) {
            restoreAllAcks();
            this._broadcastPending = true;
            continue;
          }
        } else if (this.omniServer) {
          const oldSrv = this.omniServer;
          this.omniServer = null;
          this._setOmniExpr('');
          await oldSrv.stop?.().catch?.(() => {});
          if (this._configSeq !== snapSeq) {
            restoreAllAcks();
            this._broadcastPending = true;
            continue;
          }
        }

        this.rebuildBundle({ deferDiskCacheWrite: true });
        const injectSnap = this.injectExpr;
        const omniSnap = this.omniExpr;
        const omniSnapHash = omniSnap ? this._getOmniExprHash(omniSnap) : '';
        let inlineDiffSnap = this.inlineDiffExpr;
        let mascotSnap = this.mascotExpr;
        let homeStudioSnap = this.homeStudioExpr;
        let chatExecVizSnap = this.chatExecVizExpr;
        let memoryPanelSnap = this.memoryPanelExpr;
        const currentCfg = typeof this.cdp.readConfig === 'function' ? this.cdp.readConfig() : {};
        if (this._isTelemetryDisabled(currentCfg)) {
          this._releaseIdleTelemetry(true);
        }

        const omniEnabled = this._isOmniEnabled(currentCfg);
        const omniBindingName = this.cdp?.OMNI_BINDING || OMNI_BINDING;
        const inlineDiffEnabled = this._isInlineDiffEnabled(currentCfg);
        if (inlineDiffEnabled && !inlineDiffSnap && typeof this.cdp.buildInlineDiffInjectExpression === 'function') {
          inlineDiffSnap = this._buildInlineDiffExprForConfig(currentCfg);
        }
        const inlineDiffHash = inlineDiffSnap ? this._getInlineDiffExprHash(inlineDiffSnap) : '';

        const mascotEnabled = this._hasMascotFile() && this._isMascotEnabled(currentCfg);
        if (mascotEnabled && !mascotSnap && typeof this.cdp.buildMascotChannelExpression === 'function') {
          mascotSnap = this._buildMascotExprForConfig(currentCfg);
        }
        const mascotHash = mascotSnap ? this._getMascotExprHash(mascotSnap) : '';
        const mascotSig = mascotEnabled ? `${this._getMascotCfgSig(currentCfg)}:${mascotHash}` : '';

        const anyHomeStudioMounted = activeItems.some((it) => Boolean(it?.homeStudioMounted));
        const homeStudioEnabled = this._hasHomeStudioFile() && this._isHomeStudioEnabled(currentCfg);
        if (homeStudioEnabled && anyHomeStudioMounted && !homeStudioSnap && typeof this.cdp.buildHomeStudioChannelExpression === 'function') {
          homeStudioSnap = this._buildHomeStudioExprForConfig(currentCfg);
        }
        const homeStudioHash = homeStudioSnap ? this._getHomeStudioExprHash(homeStudioSnap) : '';
        const homeStudioSig = homeStudioEnabled ? `${this._getHomeStudioCfgSig(currentCfg)}:${homeStudioHash}` : '';

        const chatExecVizEnabled = this._hasChatExecVizFile() && this._isChatExecVizEnabled(currentCfg);
        if (chatExecVizEnabled && !chatExecVizSnap && typeof this.cdp.buildChatExecVizChannelExpression === 'function') {
          chatExecVizSnap = this._ensureChatExecVizExpr(currentCfg);
        }
        const chatExecVizHash = chatExecVizEnabled && chatExecVizSnap ? (this.chatExecVizHash || this._resolveExprHash(chatExecVizSnap)) : '';

        const memoryBindingName = this.cdp?.MEMORY_BINDING || MEMORY_BINDING;
        const memoryPanelEnabled = this._hasMemoryPanelFile() && this._isMemoryPanelEnabled(currentCfg);
        if (memoryPanelEnabled && !memoryPanelSnap && typeof this.cdp.buildMemoryPanelChannelExpression === 'function') {
          memoryPanelSnap = this._ensureMemoryPanelExpr(currentCfg);
        }
        const memoryPanelHash = memoryPanelEnabled && memoryPanelSnap ? (this.memoryPanelHash || this._resolveExprHash(memoryPanelSnap)) : '';

        const canFastRefresh = typeof this.cdp.buildConfigRefreshExpression === 'function';
        const baseRefreshExpr = canFastRefresh ? this.cdp.buildConfigRefreshExpression() : null;
        if (activeItems.length === 0) continue;

        await Promise.allSettled(
          activeItems.map((entry) =>
            this._runEntryExclusive(entry, async () => {
              if (!entry || entry.session.closed) return;
              const entryAck = perEntryAck.get(entry) || 0;
              const abortIfStale = () => {
                if (this._configSeq !== snapSeq) {
                  if (entryAck > 0) {
                    entry.pendingAckEpoch = Math.max(Number(entry.pendingAckEpoch || 0), entryAck);
                  }
                  this._broadcastPending = true;
                  return true;
                }
                return entry.session.closed;
              };
              if (abortIfStale()) return;

              const refreshExpr =
                canFastRefresh && entryAck > 0
                  ? this.cdp.buildConfigRefreshExpression(null, { __ackEpoch: entryAck })
                  : baseRefreshExpr;
              let refreshedFast = false;
              let skippedStale = false;
              if (refreshExpr) {
                if (abortIfStale()) return;
                const fastRes = await entry.session.evaluate(refreshExpr).catch(() => null);
                if (fastRes && fastRes.refreshed) {
                  refreshedFast = true;
                  skippedStale = Boolean(fastRes.skippedStale);
                }
              }
              if (abortIfStale()) return;
              if (!refreshedFast && !entry.session.closed) {
                await entry.session.evaluate(injectSnap).catch(() => {});
              }
              if (abortIfStale()) return;

              const hadOmni = Boolean(entry.omniScriptId || entry.lastOmniExprHash);
              const omniChanged = Boolean(omniEnabled && omniSnap && (entry.lastOmniExprHash !== omniSnapHash || !entry.omniScriptId));
              if (omniEnabled && omniSnap) {
                if (!skippedStale && !entry.session.closed && (!refreshedFast || omniChanged)) {
                  await entry.session.send('Runtime.addBinding', { name: omniBindingName }).catch(() => {});
                  await entry.session.evaluate(omniSnap).catch(() => {});
                }
              } else if (hadOmni && !skippedStale && !entry.session.closed) {
                await entry.session.evaluate(this._buildOmniCleanupExpression()).catch(() => {});
              }
              if (abortIfStale()) return;

              const hadInlineDiff = Boolean(entry.inlineDiffScriptId || entry.inlineDiffMounted);
              const inlineDiffChanged = Boolean(
                inlineDiffEnabled &&
                  inlineDiffSnap &&
                  !entry.inlineDiffSkipped &&
                  (entry.lastInlineDiffHash !== inlineDiffHash || !entry.inlineDiffScriptId || !entry.inlineDiffMounted)
              );
              if (inlineDiffEnabled && inlineDiffSnap) {
                if (!skippedStale && !entry.session.closed && !entry.inlineDiffSkipped && (!refreshedFast || inlineDiffChanged)) {
                  await this._ensureInlineDiffBinding(entry);
                  const evalRes = await entry.session.evaluate(inlineDiffSnap).catch(() => null);
                  await this._recordInlineDiffEvalOutcome(entry, evalRes, inlineDiffHash);
                }
              } else if (hadInlineDiff && !skippedStale && !entry.session.closed) {
                await this._removeInlineDiffBinding(entry);
                await entry.session.evaluate(this._getInlineDiffCleanupExpression()).catch(() => {});
                entry.inlineDiffMounted = false;
                entry.inlineDiffSkipped = false;
                entry.lastInlineDiffHash = '';
              }
              if (abortIfStale()) return;

              const hadMascot = Boolean(entry.mascotScriptId || entry.mascotMounted);
              const mascotChanged = Boolean(
                mascotEnabled &&
                  mascotSnap &&
                  (entry.lastMascotSig !== mascotSig || !entry.mascotScriptId || !entry.mascotMounted)
              );
              if (mascotEnabled && mascotSnap) {
                if (!skippedStale && !entry.session.closed && (!refreshedFast || mascotChanged)) {
                  const evalRes = await entry.session.evaluate(mascotSnap).catch(() => null);
                  if (evalRes && evalRes.ok) {
                    entry.mascotMounted = true;
                    entry.lastMascotSig = mascotSig;
                  }
                }
              } else if ((hadMascot || !this._isMascotEnabled(currentCfg)) && !skippedStale && !entry.session.closed) {
                if (hadMascot) {
                  await entry.session.evaluate(this._getMascotCleanupExpression()).catch(() => {});
                }
                entry.mascotMounted = false;
                entry.lastMascotSig = '';
              }
              if (abortIfStale()) return;

              const hadHomeStudio = Boolean(entry.homeStudioScriptId || entry.homeStudioMounted);
              const homeStudioChanged = Boolean(
                homeStudioEnabled &&
                  entry.homeStudioMounted &&
                  homeStudioSnap &&
                  (entry.lastHomeStudioSig !== homeStudioSig || !entry.homeStudioScriptId)
              );
              if (homeStudioEnabled && entry.homeStudioMounted && homeStudioSnap) {
                if (!skippedStale && !entry.session.closed && (!refreshedFast || homeStudioChanged)) {
                  const evalRes = await entry.session.evaluate(homeStudioSnap).catch(() => null);
                  if (evalRes && evalRes.ok) {
                    entry.homeStudioMounted = !evalRes.skippedByLiveCfg;
                    entry.lastHomeStudioSig = homeStudioSig;
                  }
                }
              } else if (hadHomeStudio && !homeStudioEnabled && !skippedStale && !entry.session.closed) {
                await entry.session.evaluate(this._getHomeStudioCleanupExpression()).catch(() => {});
                entry.homeStudioMounted = false;
                entry.lastHomeStudioSig = '';
              }
              if (abortIfStale()) return;

              const hadChatExecViz = Boolean(entry.chatExecVizScriptId || entry.chatExecVizHash);
              const chatExecVizChanged = Boolean(
                chatExecVizEnabled &&
                  chatExecVizSnap &&
                  (entry.chatExecVizHash !== chatExecVizHash || !entry.chatExecVizScriptId)
              );
              if (chatExecVizEnabled && chatExecVizSnap) {
                if (!skippedStale && !entry.session.closed && (!refreshedFast || chatExecVizChanged)) {
                  const evalRes = await entry.session.evaluate(chatExecVizSnap).catch(() => null);
                  if (evalRes && evalRes.ok) {
                    entry.chatExecVizHash = evalRes.codeHash || chatExecVizHash;
                  }
                }
              } else if (hadChatExecViz && !chatExecVizEnabled && !skippedStale && !entry.session.closed) {
                await entry.session.evaluate(this._getChatExecVizCleanupExpression()).catch(() => {});
                entry.chatExecVizHash = '';
              }
              if (abortIfStale()) return;

              const hadMemoryPanel = Boolean(entry.memoryPanelScriptId || entry.memoryPanelHash);
              const memoryPanelChanged = Boolean(
                memoryPanelEnabled &&
                  memoryPanelSnap &&
                  (entry.memoryPanelHash !== memoryPanelHash || !entry.memoryPanelScriptId)
              );
              if (memoryPanelEnabled && memoryPanelSnap) {
                if (!skippedStale && !entry.session.closed && (!refreshedFast || memoryPanelChanged)) {
                  if (memoryBindingName) {
                    await entry.session.send('Runtime.addBinding', { name: memoryBindingName }).catch(() => {});
                  }
                  const evalRes = await entry.session.evaluate(memoryPanelSnap).catch(() => null);
                  if (evalRes && evalRes.ok) {
                    entry.memoryPanelHash = evalRes.codeHash || memoryPanelHash;
                  }
                }
              } else if (hadMemoryPanel && !memoryPanelEnabled && !skippedStale && !entry.session.closed) {
                await entry.session.evaluate(this._getMemoryPanelCleanupExpression()).catch(() => {});
                if (memoryBindingName) {
                  await entry.session.send('Runtime.removeBinding', { name: memoryBindingName }).catch(() => {});
                }
                entry.memoryPanelHash = '';
              }

              // Coalesce persistent NewDocument script replacement if a newer mutation is already queued
              if (this._broadcastPending || this._configSeq !== snapSeq || entry.session.closed) {
                return;
              }
              if (entry.scriptId) {
                await entry.session
                  .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId })
                  .catch(() => {});
                entry.scriptId = null;
              }
              const addRes = await entry.session
                .send('Page.addScriptToEvaluateOnNewDocument', { source: injectSnap })
                .catch(() => null);
              if (addRes && addRes.identifier) {
                entry.scriptId = addRes.identifier;
              }

              if (!omniSnap) {
                if (entry.omniScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId })
                    .catch(() => {});
                  entry.omniScriptId = null;
                }
                entry.lastOmniExprHash = '';
              } else if (omniChanged && !entry.session.closed) {
                if (entry.omniScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId })
                    .catch(() => {});
                  entry.omniScriptId = null;
                }
                const omniAdd = await entry.session
                  .send('Page.addScriptToEvaluateOnNewDocument', { source: omniSnap })
                  .catch(() => null);
                if (omniAdd && omniAdd.identifier) {
                  entry.omniScriptId = omniAdd.identifier;
                  entry.lastOmniExprHash = omniSnapHash;
                }
              }

              if (!inlineDiffEnabled || !inlineDiffSnap) {
                if (entry.inlineDiffScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId })
                    .catch(() => {});
                  entry.inlineDiffScriptId = null;
                }
                entry.lastInlineDiffScriptHash = '';
              } else if ((entry.lastInlineDiffScriptHash !== inlineDiffHash || !entry.inlineDiffScriptId) && !entry.session.closed) {
                if (entry.inlineDiffScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId })
                    .catch(() => {});
                  entry.inlineDiffScriptId = null;
                }
                const inlineDiffAdd = await entry.session
                  .send('Page.addScriptToEvaluateOnNewDocument', { source: inlineDiffSnap })
                  .catch(() => null);
                if (inlineDiffAdd && inlineDiffAdd.identifier) {
                  entry.inlineDiffScriptId = inlineDiffAdd.identifier;
                  entry.lastInlineDiffScriptHash = inlineDiffHash;
                }
              }

              if (!mascotEnabled || !mascotSnap) {
                if (entry.mascotScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.mascotScriptId })
                    .catch(() => {});
                  entry.mascotScriptId = null;
                }
                entry.lastMascotScriptSig = '';
              } else if ((entry.lastMascotScriptSig !== mascotSig || !entry.mascotScriptId) && !entry.session.closed) {
                if (entry.mascotScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.mascotScriptId })
                    .catch(() => {});
                  entry.mascotScriptId = null;
                }
                const mAdd = await entry.session
                  .send('Page.addScriptToEvaluateOnNewDocument', { source: mascotSnap })
                  .catch(() => null);
                if (mAdd && mAdd.identifier) {
                  entry.mascotScriptId = mAdd.identifier;
                  entry.lastMascotScriptSig = mascotSig;
                }
              }

              if (!homeStudioEnabled || !homeStudioSnap || !entry.homeStudioMounted) {
                if (!homeStudioEnabled && entry.homeStudioScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.homeStudioScriptId })
                    .catch(() => {});
                  entry.homeStudioScriptId = null;
                  entry.lastHomeStudioScriptSig = '';
                }
              } else if ((entry.lastHomeStudioScriptSig !== homeStudioSig || !entry.homeStudioScriptId) && !entry.session.closed) {
                if (entry.homeStudioScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.homeStudioScriptId })
                    .catch(() => {});
                  entry.homeStudioScriptId = null;
                }
                const hsAdd = await entry.session
                  .send('Page.addScriptToEvaluateOnNewDocument', { source: homeStudioSnap })
                  .catch(() => null);
                if (hsAdd && hsAdd.identifier) {
                  entry.homeStudioScriptId = hsAdd.identifier;
                  entry.lastHomeStudioScriptSig = homeStudioSig;
                }
              }

              if (!chatExecVizEnabled || !chatExecVizSnap) {
                if (entry.chatExecVizScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.chatExecVizScriptId })
                    .catch(() => {});
                  entry.chatExecVizScriptId = null;
                }
                entry.chatExecVizScriptHash = '';
              } else if ((entry.chatExecVizScriptHash !== chatExecVizHash || !entry.chatExecVizScriptId) && !entry.session.closed) {
                if (entry.chatExecVizScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.chatExecVizScriptId })
                    .catch(() => {});
                  entry.chatExecVizScriptId = null;
                }
                const evAdd = await entry.session
                  .send('Page.addScriptToEvaluateOnNewDocument', { source: chatExecVizSnap })
                  .catch(() => null);
                if (evAdd && evAdd.identifier) {
                  entry.chatExecVizScriptId = evAdd.identifier;
                  entry.chatExecVizScriptHash = chatExecVizHash;
                }
              }

              if (!memoryPanelEnabled || !memoryPanelSnap) {
                if (entry.memoryPanelScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.memoryPanelScriptId })
                    .catch(() => {});
                  entry.memoryPanelScriptId = null;
                }
                entry.memoryPanelScriptHash = '';
              } else if ((entry.memoryPanelScriptHash !== memoryPanelHash || !entry.memoryPanelScriptId) && !entry.session.closed) {
                if (entry.memoryPanelScriptId) {
                  await entry.session
                    .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.memoryPanelScriptId })
                    .catch(() => {});
                  entry.memoryPanelScriptId = null;
                }
                const mpAdd = await entry.session
                  .send('Page.addScriptToEvaluateOnNewDocument', { source: memoryPanelSnap })
                  .catch(() => null);
                if (mpAdd && mpAdd.identifier) {
                  entry.memoryPanelScriptId = mpAdd.identifier;
                  entry.memoryPanelScriptHash = memoryPanelHash;
                }
              }
            })
          )
        );
      }
    } finally {
      this._broadcastRunning = false;
      const waiters = this._broadcastWaiters.splice(0);
      for (const resolve of waiters) {
        try {
          resolve();
        } catch {}
      }
    }
  }

  _targetKey(target) {
    if (!target || typeof target !== 'object') return '';
    return String(target.id || target.targetId || target.webSocketDebuggerUrl || '').trim();
  }

  _normalizeIgnoreUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!s) return '';
    try {
      const u = new URL(s);
      return `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${u.pathname}`;
    } catch {
      return s.split(/[?#]/)[0].toLowerCase();
    }
  }

  _markTargetIgnored(target, urlOverride = '') {
    const key = this._targetKey(target);
    if (!key) return;
    const normUrl = this._normalizeIgnoreUrl(urlOverride || target?.url || '');
    if (this.ignoredTargets.has(key)) {
      this.ignoredTargets.delete(key);
    } else if (this.ignoredTargets.size >= 256) {
      const oldest = this.ignoredTargets.keys().next().value;
      if (oldest !== undefined) this.ignoredTargets.delete(oldest);
    }
    this.ignoredTargets.set(key, normUrl);
  }

  isTargetIgnored(target) {
    const key = this._targetKey(target);
    if (!key || !this.ignoredTargets.has(key)) return false;
    const prevNorm = this.ignoredTargets.get(key);
    const curNorm = this._normalizeIgnoreUrl(target?.url || '');
    if (curNorm && prevNorm && curNorm !== prevNorm) {
      this.ignoredTargets.delete(key);
      return false;
    }
    return true;
  }

  _isEligibleDaemonTarget(target) {
    const checkFn = typeof this.cdp?.isEligibleTarget === 'function' ? this.cdp.isEligibleTarget : isEligibleTarget;
    const canMultiplex = Boolean(
      this.browserSession &&
        !this.browserSession.closed &&
        typeof this.browserSession.createChildSession === 'function' &&
        target?.id
    );
    const candidate =
      canMultiplex && target && !target.webSocketDebuggerUrl
        ? { ...target, webSocketDebuggerUrl: `target:${target.id}` }
        : target;
    if (!checkFn(candidate)) return false;
    return !this.isTargetIgnored(target);
  }

  _resolveTargetSessionKey(target) {
    if (!target || typeof target !== 'object') return '';
    if (target.webSocketDebuggerUrl) {
      if (this.sessions.has(target.webSocketDebuggerUrl)) return target.webSocketDebuggerUrl;
      if (target.id) {
        const altKey = `target:${target.id}`;
        if (this.sessions.has(altKey)) return altKey;
      }
      return target.webSocketDebuggerUrl;
    }
    if (target.id) {
      for (const [k, e] of this.sessions.entries()) {
        if (e && e.pageId === target.id) return k;
      }
      return `target:${target.id}`;
    }
    return '';
  }

  _detachMultiplexedSession(session) {
    if (!session || !session.sessionId || session._detachedRemotely || session._detachSent) return;
    session._detachSent = true;
    const bs = session.parent || this.browserSession;
    if (bs && !bs.closed && typeof bs.send === 'function') {
      bs.send('Target.detachFromTarget', { sessionId: session.sessionId }, 1000).catch(() => {});
    }
  }

  _closeEntrySession(session) {
    if (!session) return;
    this._detachMultiplexedSession(session);
    if (session.sessionId && typeof session.detachLocal === 'function') {
      session.detachLocal();
    } else if (typeof session.close === 'function') {
      session.close();
    }
  }

  async _connectTargetSession(target) {
    if (
      this.browserSession &&
      !this.browserSession.closed &&
      typeof this.browserSession.createChildSession === 'function' &&
      target?.id
    ) {
      const bs = this.browserSession;
      if (!bs._prismDetachHooked && typeof bs.on === 'function') {
        bs._prismDetachHooked = true;
        bs.on('Target.detachedFromTarget', (params) => {
          const sid = params?.sessionId;
          if (!sid) return;
          for (const entry of this.sessions.values()) {
            if (entry?.session?.sessionId === sid) {
              entry.session._detachedRemotely = true;
              if (typeof entry.session.detachLocal === 'function') {
                entry.session.detachLocal();
              }
            }
          }
        });
      }
      try {
        const att = await bs.send('Target.attachToTarget', { targetId: target.id, flatten: true }, 2500);
        if (att?.sessionId) {
          return bs.createChildSession(att.sessionId, target.id);
        }
      } catch {
        if (!target.webSocketDebuggerUrl) {
          throw new Error('CDP Target.attachToTarget failed');
        }
      }
    }
    if (!target?.webSocketDebuggerUrl) {
      throw new Error('CDP target missing webSocketDebuggerUrl');
    }
    return await this.cdp.CdpSession.connect(target.webSocketDebuggerUrl, 3500);
  }

  async applyToEntry(entry) {
    return this._runEntryExclusive(entry, async () => {
      if (!entry || entry.session.closed) return null;
      const readCfg = () => (typeof this.cdp?.readConfig === 'function' ? this.cdp.readConfig() : null);
      let cfgSeq = this._configSeq;
      let cfg = readCfg();
      const getCurrentCfg = () => {
        if (this._configSeq !== cfgSeq) {
          cfgSeq = this._configSeq;
          cfg = readCfg();
        }
        return cfg;
      };
      const omniEnabledInit = this._isOmniEnabled(cfg);
      if (omniEnabledInit) {
        await this.ensureOmniServer().catch(() => null);
      }
      if (!this.injectExpr) {
        this.rebuildBundle();
      } else {
        const curCfg = getCurrentCfg();
        const chOpts = this._getChannelCacheOpts(true);
        let usedChCache = false;
        if (!omniEnabledInit) {
          this._setOmniExpr('');
        } else if (this.omniServer && !this.omniExpr && typeof this.cdp.buildOmniClientExpression === 'function') {
          this._setOmniExpr(
            chOpts
              ? this.cdp.buildOmniClientExpression(this.omniServer.getServerInfo(), null, chOpts)
              : this.cdp.buildOmniClientExpression(this.omniServer.getServerInfo())
          );
          if (chOpts) usedChCache = true;
        }
        if (!this.inlineDiffExpr && this._isInlineDiffEnabled(curCfg) && typeof this.cdp.buildInlineDiffInjectExpression === 'function') {
          this._buildInlineDiffExprForConfig(curCfg, chOpts);
          if (chOpts && this.inlineDiffExpr) usedChCache = true;
        }
        if (!this.chatExecVizExpr && this._isChatExecVizEnabled(curCfg) && typeof this.cdp.buildChatExecVizChannelExpression === 'function') {
          this._ensureChatExecVizExpr(curCfg, chOpts);
          if (chOpts && this.chatExecVizExpr) usedChCache = true;
        }
        if (!this.memoryPanelExpr && this._isMemoryPanelEnabled(curCfg) && typeof this.cdp.buildMemoryPanelChannelExpression === 'function') {
          this._ensureMemoryPanelExpr(curCfg, chOpts);
          if (chOpts && this.memoryPanelExpr) usedChCache = true;
        }
        if (usedChCache && this.running) {
          this._scheduleBundleCacheFlush();
        }
      }

      if (entry.scriptId) {
        await entry.session
          .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId })
          .catch(() => {});
        entry.scriptId = null;
      }
      const addRes = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', {
        source: this.injectExpr,
      });
      if (addRes && addRes.identifier) {
        entry.scriptId = addRes.identifier;
      }
      const expectedDocGen = entry.docGen;
      const mainRes = await entry.session.evaluate(this.injectExpr);
      this._markHostDomVerified(entry, expectedDocGen, mainRes?.status === 'ok');

      if (mainRes && mainRes.status === 'skipped-non-host') {
        if (entry.scriptId) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId })
            .catch(() => {});
          entry.scriptId = null;
        }
        if (entry.omniScriptId) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId })
            .catch(() => {});
          entry.omniScriptId = null;
        }
        entry.lastOmniExprHash = '';
        if (entry.inlineDiffScriptId) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId })
            .catch(() => {});
          entry.inlineDiffScriptId = null;
        }
        await this._removeInlineDiffBinding(entry);
        entry.inlineDiffMounted = false;
        entry.inlineDiffSkipped = true;
        entry.lastInlineDiffHash = '';
        entry.lastInlineDiffScriptHash = '';
        await this._resetMascotEntryState(entry);
        await this._resetHomeStudioEntryState(entry);
        this._resetMdReaderEntryState(entry);
        await this._resetChatExecVizEntryState(entry);
        await this._resetMemoryPanelEntryState(entry);
        return mainRes;
      }

      const cfgNow = getCurrentCfg();
      const omniBindingName = this.cdp?.OMNI_BINDING || OMNI_BINDING;
      const hadOmniBefore = Boolean(entry.omniScriptId || entry.lastOmniExprHash);
      if (entry.omniScriptId) {
        await entry.session
          .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId })
          .catch(() => {});
        entry.omniScriptId = null;
      }
      const omniEnabledNow = this._isOmniEnabled(cfgNow);
      if (omniEnabledNow && this.omniExpr) {
        await entry.session.send('Runtime.addBinding', { name: omniBindingName }).catch(() => {});
        const omniAdd = await entry.session
          .send('Page.addScriptToEvaluateOnNewDocument', { source: this.omniExpr })
          .catch(() => null);
        if (omniAdd && omniAdd.identifier) {
          entry.omniScriptId = omniAdd.identifier;
          entry.lastOmniExprHash = this._getOmniExprHash(this.omniExpr);
        }
        await entry.session.evaluate(this.omniExpr).catch(() => null);
      } else {
        if (hadOmniBefore) {
          await entry.session.evaluate(this._buildOmniCleanupExpression()).catch(() => null);
        }
        entry.lastOmniExprHash = '';
      }

      const hadInlineDiffBefore = Boolean(entry.inlineDiffScriptId || entry.inlineDiffMounted);
      if (entry.inlineDiffScriptId) {
        await entry.session
          .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId })
          .catch(() => {});
        entry.inlineDiffScriptId = null;
      }
      const inlineDiffCfgNow = getCurrentCfg();
      const inlineDiffEnabledNow = this._isInlineDiffEnabled(inlineDiffCfgNow);
      if (inlineDiffEnabledNow && !this.inlineDiffExpr && typeof this.cdp.buildInlineDiffInjectExpression === 'function') {
        this._buildInlineDiffExprForConfig(inlineDiffCfgNow);
      }
      if (inlineDiffEnabledNow && this.inlineDiffExpr) {
        await this._ensureInlineDiffBinding(entry);
        const inlineDiffAdd = await entry.session
          .send('Page.addScriptToEvaluateOnNewDocument', { source: this.inlineDiffExpr })
          .catch(() => null);
        if (inlineDiffAdd && inlineDiffAdd.identifier) {
          entry.inlineDiffScriptId = inlineDiffAdd.identifier;
        }
        const evalRes = await entry.session.evaluate(this.inlineDiffExpr).catch(() => null);
        const inlineDiffHash = this._getInlineDiffExprHash(this.inlineDiffExpr);
        await this._recordInlineDiffEvalOutcome(entry, evalRes, inlineDiffHash);
        if (inlineDiffAdd && inlineDiffAdd.identifier) {
          entry.lastInlineDiffScriptHash = inlineDiffHash;
        } else {
          entry.lastInlineDiffScriptHash = '';
        }
      } else {
        if (hadInlineDiffBefore) {
          await this._removeInlineDiffBinding(entry);
          await entry.session.evaluate(this._getInlineDiffCleanupExpression()).catch(() => null);
        }
        entry.inlineDiffMounted = false;
        entry.inlineDiffSkipped = false;
        entry.lastInlineDiffHash = '';
        entry.lastInlineDiffScriptHash = '';
      }

      await this._syncMascotOnEntry(entry, getCurrentCfg(), {
        forceReplaceScript: true,
        forceEval: true,
        evalTimeoutMs: 0,
        cleanupTimeoutMs: 0,
      });

      if (entry.homeStudioMounted || entry.homeStudioScriptId) {
        await this._syncHomeStudioOnEntry(entry, getCurrentCfg(), {
          forceReplaceScript: true,
          forceEval: true,
          evalTimeoutMs: 0,
          cleanupTimeoutMs: 0,
        });
      }
      entry.settingsChannelDelivered = false;
      if (entry.mdReaderHash) {
        entry.mdReaderHash = '';
        await this._deliverMdReaderChannelToEntry(entry);
      }
      await this._deliverChatExecVizToEntry(entry, getCurrentCfg(), {
        forceReplaceScript: true,
        forceEval: true,
        runCleanup: Boolean(entry.chatExecVizHash || entry.chatExecVizScriptId),
        evalTimeoutMs: 0,
      });
      await this._deliverMemoryPanelToEntry(entry, getCurrentCfg(), {
        forceReplaceScript: true,
        forceEval: true,
        runCleanup: Boolean(entry.memoryPanelHash || entry.memoryPanelScriptId),
        evalTimeoutMs: 0,
      });

      entry.lastVerifyAt = Date.now();
      entry.healthyStreak = 1;
      entry.verifyDirty = false;
      entry.lastVerifiedCodeHash = this.codeHash || '';
      return mainRes;
    });
  }

  _enqueueFreezeReport(entry, rawPayload) {
    let parsed;
    try {
      parsed = JSON.parse(rawPayload);
    } catch {
      return;
    }
    const list = Array.isArray(parsed?.events) ? parsed.events : [];
    if (!list.length) return;
    const pageUrl = String(parsed?.url || entry?.url || '').slice(0, 120);
    const targetId = String(entry?.pageId || entry?.target?.id || '').slice(0, 24);
    const lines = [];
    const cap = Math.min(32, list.length);
    for (let i = 0; i < cap; i++) {
      const ev = list[i];
      if (!ev || typeof ev !== 'object' || typeof ev.k !== 'string') continue;
      lines.push(JSON.stringify({ ...ev, url: pageUrl, target: targetId, pid: process.pid }));
    }
    if (!lines.length || !this.freezeLogFile) return;
    const chunk = lines.join('\n') + '\n';
    const logPath = this.freezeLogFile;
    this._freezeWriteChain = (this._freezeWriteChain || Promise.resolve())
      .then(async () => {
        await fs.promises.mkdir(path.dirname(logPath), { recursive: true });
        const st = await fs.promises.stat(logPath).catch(() => null);
        if (st && st.size >= FREEZE_LOG_MAX_BYTES) {
          await fs.promises.rename(logPath, `${logPath}.1`).catch(() => {});
        }
        await fs.promises.appendFile(logPath, chunk, 'utf8');
      })
      .catch(() => {});
    return this._freezeWriteChain;
  }

  // ── 5 Active Bindings Dispatcher ───────────────────────────────────────────
  async handleBindingCall(entry, { name, payload, executionContextId }) {
    if (!this._isTrustedMainFrameBindingCall(entry, executionContextId)) {
      if (!entry || entry.mainFrameId || entry.session?.closed) return;
      const hasCtxId = typeof executionContextId === 'number';
      const meta = hasCtxId && entry.contextFrames instanceof Map ? entry.contextFrames.get(executionContextId) : null;
      if (meta && (meta.isDefault !== true || (meta.type && meta.type !== 'default'))) return;
      await this._ensureMainFrameId(entry, 3000, 0);
      if (!this._isTrustedMainFrameBindingCall(entry, executionContextId)) return;
    }

    // 1. SETTING_BINDING + LEGACY_SETTING_BINDING
    if (name === this.cdp.SETTING_BINDING || name === this.cdp.LEGACY_SETTING_BINDING) {
      if (typeof payload !== 'string' || payload.length > 8192) return;
      try {
        const parsed = JSON.parse(payload);
        if (!parsed || typeof parsed !== 'object') return;
        if (parsed.action === 'request-settings-panel') {
          await this._deliverSettingsChannelToEntry(entry, executionContextId);
          return;
        }
        if (parsed.action === 'request-home-studio-panel' || parsed.action === 'request-home-studio') {
          await this._deliverHomeStudioChannelToEntry(entry, executionContextId);
          return;
        }
        if (parsed.action === 'request-md-reader') {
          await this._deliverMdReaderChannelToEntry(entry, executionContextId);
          return;
        }
        const updated =
          parsed.action === 'patch-batch' && parsed.entries && typeof parsed.entries === 'object'
            ? this.updateConfigBatch(parsed.entries)
            : this.updateConfigSetting(parsed.key, parsed.value);
        if (updated) {
          if (entry && Number.isSafeInteger(parsed.clientEpoch) && parsed.clientEpoch > 0) {
            entry.pendingAckEpoch = parsed.clientEpoch;
          }
          await this.broadcastConfigRefresh();
        }
      } catch {}
      return;
    }

    // 2. METRICS_BINDING
    if (name === METRICS_BINDING) {
      if (typeof payload !== 'string' || payload.length > 4096) return;
      let parsed;
      try {
        parsed = JSON.parse(payload);
      } catch {
        return;
      }
      const reqId = parsed && Number.isSafeInteger(parsed.id) ? parsed.id : null;
      if (!reqId) return;

      let result;
      if (!this._customMetricsProvider && this._isTelemetryDisabled()) {
        this._releaseIdleTelemetry(true);
        result = {
          connection: 'disabled',
          speed: null,
          groups: [],
        };
      } else {
        this._telemetryInFlight = (this._telemetryInFlight || 0) + 1;
        this._lastTelemetryActivityAt = Date.now();
        try {
          const collector = await this.ensureMetricsCollector();
          result = await collector(parsed.input || {});
        } catch (err) {
          result = {
            connection: 'offline',
            error: err?.message || 'Metrics unavailable',
            speed: null,
            groups: [],
          };
        } finally {
          this._telemetryInFlight = Math.max(0, (this._telemetryInFlight || 1) - 1);
          this._lastTelemetryActivityAt = Date.now();
          if (!this._customMetricsProvider && this._isTelemetryDisabled() && this._telemetryInFlight === 0) {
            this._releaseIdleTelemetry(true);
          }
        }
      }
      const safeId = Number(reqId) | 0;
      const expr = `window.__agPrismMetricsResolve && window.__agPrismMetricsResolve(${safeId}, ${serializeJsonForEval(result)})`;
      const evalParams = { expression: expr, returnByValue: true };
      if (executionContextId) evalParams.contextId = executionContextId;
      await entry.session.send('Runtime.evaluate', evalParams).catch(() => {});
      return;
    }

    // 3. USAGE_BINDING
    if (name === USAGE_BINDING) {
      if (typeof payload !== 'string' || payload.length > 65536) return;
      let parsed;
      try {
        parsed = JSON.parse(payload);
      } catch {
        return;
      }
      const reqId = parsed && Number.isSafeInteger(parsed.id) ? parsed.id : null;
      if (reqId === null) return;
      this._telemetryInFlight = (this._telemetryInFlight || 0) + 1;
      this._lastTelemetryActivityAt = Date.now();
      let result;
      try {
        if (parsed.action === 'overview-native') {
          result = await handleOverviewNativeCall(parsed);
        } else if (parsed.action === 'updater') {
          const op = parsed.op;
          if (entry.hostDomVerified !== true) {
            result = { ok: false, error: 'unverified_host' };
          } else if (op === 'status') {
            result = this._autoUpdater.getStatus();
          } else if (op === 'check') {
            result = await this._autoUpdater.checkNow({ force: true });
          } else if (op === 'apply') {
            result = await this._autoUpdater.applyNow();
          } else {
            result = { ok: false, error: 'invalid_op' };
          }
        } else {
          const reqScopeKey = typeof parsed.scopeKey === 'string' && parsed.scopeKey.trim() ? parsed.scopeKey.trim() : '';
          result = await this.fetchUsageRollupBatch(parsed.items, {
            action: parsed.action || 'fetch-batch',
            includeSummaries: Boolean(parsed.includeSummaries),
            refresh: parsed?.refresh === true,
            entry,
            ...(reqScopeKey ? { scopeKey: reqScopeKey } : {}),
          });
        }
      } catch (err) {
        result = { ok: false, error: sanitizeSecretText(err?.message || err), records: [] };
      } finally {
        this._telemetryInFlight = Math.max(0, (this._telemetryInFlight || 1) - 1);
        this._lastTelemetryActivityAt = Date.now();
      }
      if (!entry.session.closed) {
        const safeId = Number(reqId) | 0;
        const resolveExpr = `window.__agPrismUsageResolve && window.__agPrismUsageResolve(${safeId}, ${serializeJsonForEval(result)})`;
        const evalParams = { expression: resolveExpr, returnByValue: true };
        if (executionContextId) evalParams.contextId = executionContextId;
        await entry.session.send('Runtime.evaluate', evalParams).catch(() => {});
      }
      return;
    }

    if (name === FREEZE_REPORT_BINDING) {
      if (typeof payload !== 'string' || payload.length > 65536) return;
      this._enqueueFreezeReport(entry, payload);
      return;
    }

    // 4. INLINE_DIFF_BINDING
    const activeInlineDiffBinding = this.cdp?.INLINE_DIFF_BINDING || INLINE_DIFF_BINDING;
    if (name === INLINE_DIFF_BINDING || name === activeInlineDiffBinding) {
      const context = typeof executionContextId === 'number' ? entry.contextFrames?.get(executionContextId) : undefined;
      const expectedDocGen = typeof entry.docGen === 'number' ? entry.docGen : null;
      const isCurrentContext = () => {
        if (!entry || entry.session?.closed) return false;
        if (entry.hostDomVerified !== true) return false;
        if (!this._isTrustedMainFrameBindingCall(entry, executionContextId)) return false;
        if (typeof executionContextId !== 'number' || !context) return false;
        if (context.isDefault !== true || (context.type && context.type !== 'default')) return false;
        if (!entry.mainFrameId || context.frameId !== entry.mainFrameId) return false;
        if (!(entry.contextFrames instanceof Map) || entry.contextFrames.get(executionContextId) !== context) {
          return false;
        }
        if (typeof entry.docGen === 'number') {
          if (typeof entry.verifiedDocGen === 'number' && entry.verifiedDocGen !== entry.docGen) {
            return false;
          }
          if (expectedDocGen !== null && entry.docGen !== expectedDocGen) {
            return false;
          }
          if (typeof context.docGen === 'number' && context.docGen !== entry.docGen) {
            return false;
          }
        }
        if (typeof entry.hostContextId === 'number' && entry.hostContextId !== executionContextId) {
          return false;
        }
        return true;
      };
      if (!isCurrentContext()) return;
      if (typeof payload !== 'string') return;
      if (payload.length > INLINE_DIFF_MAX_PAYLOAD_BYTES) return;
      if (Buffer.byteLength(payload, 'utf8') > INLINE_DIFF_MAX_PAYLOAD_BYTES) return;
      let parsed;
      try {
        parsed = JSON.parse(payload);
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      if (!Number.isSafeInteger(parsed.id) || parsed.id < 0) return;
      if (parsed.action !== 'readInlineDiff') return;
      if (typeof parsed.uri !== 'string' || parsed.uri.length > INLINE_DIFF_MAX_URI_LENGTH) return;

      const reqId = serializeJsonForEval(Math.trunc(Number(parsed.id)));
      const hints =
        parsed.hints && typeof parsed.hints === 'object' && !Array.isArray(parsed.hints)
          ? {
              additions: Number.isSafeInteger(parsed.hints.additions) && parsed.hints.additions >= 0 ? parsed.hints.additions : 0,
              deletions: Number.isSafeInteger(parsed.hints.deletions) && parsed.hints.deletions >= 0 ? parsed.hints.deletions : 0,
            }
          : undefined;
      let resp;
      try {
        resp = await readSafeInlineDiff(parsed.uri, hints ? { hints } : {});
      } catch {
        resp = { ok: false, error: 'internal_error' };
      }
      if (isCurrentContext()) {
        const resolveExpr = `window.__agPrismInlineDiffResolve?.(${reqId}, ${serializeJsonForEval(resp)})`;
        await entry.session
          .send('Runtime.evaluate', {
            expression: resolveExpr,
            contextId: executionContextId,
            returnByValue: true,
          })
          .catch(() => {});
      }
      return resp;
    }

    // 5. OMNI_BINDING
    const activeOmniBinding = this.cdp?.OMNI_BINDING || OMNI_BINDING;
    if (name === OMNI_BINDING || name === activeOmniBinding) {
      if (typeof payload !== 'string' || payload.length > 65536) return;
      let parsed;
      try {
        parsed = JSON.parse(payload);
      } catch {
        return;
      }
      const reqId = parsed && Number.isSafeInteger(parsed.id) ? parsed.id : null;
      if (reqId === null) return;
      const action = typeof parsed.action === 'string' ? parsed.action : '';
      const mergedParams = {
        ...parsed,
        ...(parsed.params && typeof parsed.params === 'object' ? parsed.params : {}),
        ...(parsed.input && typeof parsed.input === 'object' ? parsed.input : {}),
        ...(parsed.payload && typeof parsed.payload === 'object' ? parsed.payload : {}),
      };
      let result;
      if (!this._isOmniEnabled()) {
        result = { ok: false, error: 'omni_disabled' };
      } else {
        try {
          const srv = await this.ensureOmniServer();
          result = await srv.handleRpcAction(action, mergedParams);
        } catch (err) {
          result = { ok: false, error: sanitizeSecretText(err?.message || err) };
        }
      }
      if (!entry.session.closed) {
        const safeId = Number(reqId) | 0;
        const jsonRes = serializeJsonForEval(result);
        const resolveExpr = `(() => { const r = ${jsonRes}; const b = window.__agPrismOmniBridge; if (b && typeof b.resolve === 'function') b.resolve(${safeId}, r); if (typeof window.__agPrismOmniResolve === 'function' && (!b || window.__agPrismOmniResolve !== b.resolve)) window.__agPrismOmniResolve(${safeId}, r); })()`;
        const evalParams = { expression: resolveExpr, returnByValue: true };
        if (executionContextId) evalParams.contextId = executionContextId;
        await entry.session.send('Runtime.evaluate', evalParams).catch(() => {});
      }
      return;
    }

    // 6. MEMORY_BINDING
    const activeMemoryBinding = this.cdp?.MEMORY_BINDING || MEMORY_BINDING;
    if (name === MEMORY_BINDING || name === activeMemoryBinding) {
      const context = typeof executionContextId === 'number' ? entry.contextFrames?.get(executionContextId) : undefined;
      const expectedDocGen = typeof entry.docGen === 'number' ? entry.docGen : null;
      const isCurrentMemoryContext = () => {
        if (!entry || entry.session?.closed) return false;
        if (entry.hostDomVerified !== true) return false;
        if (!this._isMemoryPanelEnabled()) return false;
        if (!this._isTrustedMainFrameBindingCall(entry, executionContextId)) return false;
        if (typeof executionContextId !== 'number' || executionContextId <= 0 || !context) return false;
        if (context.isDefault !== true || (context.type && context.type !== 'default')) return false;
        if (!entry.mainFrameId || context.frameId !== entry.mainFrameId) return false;
        if (!(entry.contextFrames instanceof Map) || entry.contextFrames.get(executionContextId) !== context) {
          return false;
        }
        if (typeof entry.docGen === 'number') {
          if (typeof entry.verifiedDocGen === 'number' && entry.verifiedDocGen !== entry.docGen) {
            return false;
          }
          if (expectedDocGen !== null && entry.docGen !== expectedDocGen) {
            return false;
          }
          if (typeof context.docGen === 'number' && context.docGen !== entry.docGen) {
            return false;
          }
        }
        if (typeof entry.hostContextId === 'number' && entry.hostContextId !== executionContextId) {
          return false;
        }
        return true;
      };
      if (!isCurrentMemoryContext()) return;
      if (typeof payload !== 'string') return;
      if (payload.length > MEMORY_BRIDGE_MAX_PAYLOAD_BYTES || Buffer.byteLength(payload, 'utf8') > MEMORY_BRIDGE_MAX_PAYLOAD_BYTES) {
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(payload);
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      if (!Number.isSafeInteger(parsed.id) || parsed.id < 0) return;
      const safeId = Math.trunc(Number(parsed.id));
      let res;
      try {
        res = await handleMemoryBridgeCall(parsed);
      } catch (err) {
        res = {
          ok: false,
          status: 500,
          data: null,
          error: sanitizeSecretText(err?.message || err),
        };
      }
      if (isCurrentMemoryContext()) {
        const resolveExpr = `window.__agPrismMemoryResolve?.(${safeId}, ${serializeJsonForEval(res)})`;
        await entry.session
          .send('Runtime.evaluate', {
            expression: resolveExpr,
            contextId: executionContextId,
            returnByValue: true,
          })
          .catch(() => {});
      }
      return res;
    }
  }

  // ── Target Attach, Self-Heal & Discovery ───────────────────────────────────
  async attachTarget(target) {
    const wsKey = target?.webSocketDebuggerUrl || (target?.id ? `target:${target.id}` : '');
    if (!wsKey) return null;
    if (this.isTargetIgnored(target)) return null;
    const wsUrl = this._resolveTargetSessionKey(target) || wsKey;
    if (this.sessions.has(wsUrl)) return this.sessions.get(wsUrl);

    const session = await this._connectTargetSession(target);
    const entry = {
      wsUrl,
      pageId: target.id,
      url: String(target.url || ''),
      title: target.title || target.url || 'Antigravity',
      detectedScopeKey: '',
      _usageScopeVerified: false,
      session,
      scriptId: null,
      omniScriptId: null,
      lastOmniExprHash: '',
      inlineDiffScriptId: null,
      inlineDiffBindingAdded: false,
      inlineDiffMounted: false,
      inlineDiffSkipped: false,
      lastInlineDiffHash: '',
      lastInlineDiffScriptHash: '',
      settingsChannelDelivered: false,
      _settingsChannelInFlight: false,
      mdReaderHash: '',
      mdReaderInFlight: false,
      chatExecVizScriptId: null,
      chatExecVizHash: '',
      chatExecVizScriptHash: '',
      chatExecVizInFlight: false,
      memoryPanelScriptId: null,
      memoryPanelHash: '',
      memoryPanelScriptHash: '',
      memoryPanelInFlight: false,
      mascotScriptId: null,
      mascotMounted: false,
      lastMascotSig: '',
      lastMascotScriptSig: '',
      homeStudioScriptId: null,
      homeStudioMounted: false,
      lastHomeStudioSig: '',
      lastHomeStudioScriptSig: '',
      _homeStudioChannelInFlight: false,
      hostDomVerified: false,
      verifiedDocGen: -1,
      hostContextId: null,
      docGen: 0,
      lastVerifyAt: 0,
      healthyStreak: 0,
      verifyDirty: true,
      lastVerifiedCodeHash: '',
      mainFrameId: null,
      hasFrameTree: false,
      contextFrames: new Map(),
      pendingAckEpoch: 0,
      _healTimer: null,
      _mainFrameInFlight: null,
      _lastRuntimeResyncAt: 0,
      _opChain: Promise.resolve(),
    };
    this.sessions.set(wsUrl, entry);

    session.onClose = () => {
      this._detachMultiplexedSession(session);
      if (entry._healTimer) {
        clearTimeout(entry._healTimer);
        this._managedTimers?.delete(entry._healTimer);
        entry._healTimer = null;
      }
      if (this.sessions.get(wsUrl) === entry) {
        this.sessions.delete(wsUrl);
        if (this.sessions.size === 0 && this._prevAttachedCount > 0) {
          this._disconnectedAllSessions = true;
        }
      }
    };

    try {
      const revokeHostVerification = () => {
        entry.hostDomVerified = false;
        entry.verifiedDocGen = -1;
        entry.hostContextId = null;
        entry.docGen += 1;
        entry.inlineDiffSkipped = false;
      };
      session.on('Runtime.executionContextCreated', (params) => {
        const ctx = params?.context;
        if (!ctx || typeof ctx.id !== 'number') return;
        const aux = ctx.auxData && typeof ctx.auxData === 'object' ? ctx.auxData : {};
        const frameId = typeof aux.frameId === 'string' ? aux.frameId : '';
        const isDefault = aux.isDefault === true;
        const type = typeof aux.type === 'string' && aux.type ? aux.type : (isDefault ? 'default' : '');
        const isMainDefault = Boolean(entry.mainFrameId && frameId === entry.mainFrameId && isDefault && type === 'default');
        if (isMainDefault) {
          if (
            entry.hostDomVerified ||
            (typeof entry.hostContextId === 'number' && entry.hostContextId !== ctx.id)
          ) {
            revokeHostVerification();
            entry.verifyDirty = true;
            entry.healthyStreak = 0;
          }
        }
        entry.contextFrames.set(ctx.id, {
          frameId,
          isDefault,
          type,
          docGen: entry.docGen,
        });
      });
      session.on('Runtime.executionContextDestroyed', (params) => {
        if (typeof params?.executionContextId === 'number') {
          const destroyedId = params.executionContextId;
          const destroyedMeta = entry.contextFrames.get(destroyedId);
          entry.contextFrames.delete(destroyedId);
          const wasMainDefault = Boolean(
            destroyedMeta &&
              destroyedMeta.isDefault === true &&
              destroyedMeta.type === 'default' &&
              entry.mainFrameId &&
              destroyedMeta.frameId === entry.mainFrameId
          );
          if (destroyedId === entry.hostContextId || wasMainDefault) {
            revokeHostVerification();
            entry.verifyDirty = true;
            entry.healthyStreak = 0;
          }
        }
      });
      session.on('Runtime.executionContextsCleared', () => {
        entry.contextFrames.clear();
        revokeHostVerification();
        entry.pendingAckEpoch = 0;
        entry.settingsChannelDelivered = false;
        entry.mdReaderHash = '';
        entry.chatExecVizHash = '';
        entry.memoryPanelHash = '';
      });
      session.on('Page.frameNavigated', (params) => {
        const frame = params?.frame;
        if (frame && !frame.parentId && typeof frame.id === 'string' && frame.id) {
          entry.mainFrameId = frame.id;
          entry.hasFrameTree = true;
          revokeHostVerification();
          entry.pendingAckEpoch = 0;
          entry.settingsChannelDelivered = false;
          entry.mdReaderHash = '';
          entry.chatExecVizHash = '';
          entry.memoryPanelHash = '';
          entry.verifyDirty = true;
          entry.healthyStreak = 0;
          if (typeof frame.url === 'string' && frame.url) {
            entry.url = frame.url;
          }
        }
      });

      await session.send('Page.enable');
      await this._ensureMainFrameId(entry, 4500, 1);
      await session.send('Runtime.enable');
      session.on('Runtime.bindingCalled', (params) => {
        void this.handleBindingCall(entry, params || {});
      });

      const inlineDiffBindingName = this.cdp?.INLINE_DIFF_BINDING || INLINE_DIFF_BINDING;
      const omniBindingName = this.cdp?.OMNI_BINDING || OMNI_BINDING;
      const memoryBindingName = this.cdp?.MEMORY_BINDING || MEMORY_BINDING;
      await session.send('Runtime.addBinding', { name: this.cdp.SETTING_BINDING });
      await session.send('Runtime.addBinding', { name: this.cdp.LEGACY_SETTING_BINDING }).catch(() => {});
      await session.send('Runtime.addBinding', { name: METRICS_BINDING });
      await session.send('Runtime.addBinding', { name: USAGE_BINDING });
      if (memoryBindingName && this._isMemoryPanelEnabled()) {
        await session.send('Runtime.addBinding', { name: memoryBindingName }).catch(() => {});
      }
      await session.send('Runtime.addBinding', { name: FREEZE_REPORT_BINDING }).catch(() => {});
      if (this._isInlineDiffEnabled()) {
        await session.send('Runtime.addBinding', { name: inlineDiffBindingName });
        entry.inlineDiffBindingAdded = true;
      }
      if (this._isOmniEnabled()) {
        await session.send('Runtime.addBinding', { name: omniBindingName });
      }

      const healOnNav = () => {
        if (!this.running || entry.session.closed) return;
        entry.verifyDirty = true;
        entry.healthyStreak = 0;
        if (entry._healTimer) {
          clearTimeout(entry._healTimer);
          this._managedTimers?.delete(entry._healTimer);
          entry._healTimer = null;
        }
        const t = setTimeout(() => {
          entry._healTimer = null;
          this._managedTimers?.delete(t);
          if (!this.running || entry.session.closed) return;
          void this.verifyAndHealEntry(entry, true);
        }, 50);
        if (typeof t.unref === 'function') t.unref();
        entry._healTimer = t;
        this._managedTimers?.add(t);
      };
      session.on('Page.domContentLoadedEventFired', healOnNav);
      session.on('Page.loadEventFired', healOnNav);

      const res = await this.applyToEntry(entry);
      if (res && res.status === 'skipped-non-host') {
        this._markTargetIgnored(target, entry.url || target.url);
        this._closeEntrySession(session);
        this.sessions.delete(wsUrl);
        this.log(`[↷] Ignored non-host target: ${this._formatSafeTargetLogLabel(entry)}`);
        return null;
      }
      this.log(`[✓] Attached & injected Slate (agy-slate) v${this.cdp.PLUGIN_VERSION}: ${this._formatSafeTargetLogLabel(entry)} (${res?.status || 'ok'})`);
      return entry;
    } catch (err) {
      try {
        if (entry.scriptId) {
          await session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId });
        }
        if (entry.omniScriptId) {
          await session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId });
        }
        if (entry.inlineDiffScriptId) {
          await session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId });
          entry.inlineDiffScriptId = null;
        }
        entry.inlineDiffMounted = false;
        entry.lastInlineDiffHash = '';
        entry.lastInlineDiffScriptHash = '';
        await this._resetMascotEntryState(entry, session);
        await this._resetHomeStudioEntryState(entry, session);
        this._resetMdReaderEntryState(entry);
        await this._resetChatExecVizEntryState(entry, session);
        await this._resetMemoryPanelEntryState(entry, session);
      } catch {}
      this._closeEntrySession(session);
      this.sessions.delete(wsUrl);
      throw err;
    }
  }

  async verifyAndHealEntry(entry, force = false) {
    if (!entry || entry.session.closed) return { alive: false, ready: false, isHostDom: false };
    return this._runEntryExclusive(entry, () => this._verifyAndHealEntryUnlocked(entry, force));
  }

  async _verifyAndHealEntryUnlocked(entry, force = false) {
    if (!entry || entry.session.closed) return { alive: false, ready: false, isHostDom: false };
    const cfg = typeof this.cdp?.readConfig === 'function' ? this.cdp.readConfig() : null;
    const hasCtxMap = entry.contextFrames instanceof Map;
    const needsBindingHeal = hasCtxMap && (!entry.mainFrameId || !this._hasMainDefaultContext(entry));

    const inlineDiffAvailable =
      this._isInlineDiffEnabled(cfg) && Boolean(this.inlineDiffExpr || this._hasInlineDiffClientFile());
    const inlineDiffNeedsSync = inlineDiffAvailable
      ? !entry.inlineDiffSkipped && (!entry.inlineDiffScriptId || !entry.inlineDiffMounted)
      : Boolean(entry.inlineDiffScriptId || entry.inlineDiffMounted);

    const mascotAvailable = this._isMascotEnabled(cfg) && this._hasMascotFile();
    const expectedMascotEarlySig =
      mascotAvailable && this.mascotExpr
        ? `${this._getMascotCfgSig(cfg)}:${this._getMascotExprHash(this.mascotExpr)}`
        : '';
    const mascotNeedsSync = mascotAvailable
      ? !entry.mascotScriptId ||
        !entry.mascotMounted ||
        Boolean(expectedMascotEarlySig && (entry.lastMascotSig !== expectedMascotEarlySig || entry.lastMascotScriptSig !== expectedMascotEarlySig))
      : Boolean(entry.mascotScriptId || entry.mascotMounted);

    const homeStudioAvailable = this._isHomeStudioEnabled(cfg) && this._hasHomeStudioFile();
    const expectedHomeStudioEarlySig =
      homeStudioAvailable && this.homeStudioExpr
        ? `${this._getHomeStudioCfgSig(cfg)}:${this._getHomeStudioExprHash(this.homeStudioExpr)}`
        : '';
    const homeStudioNeedsSync = homeStudioAvailable
      ? Boolean(entry.homeStudioMounted && expectedHomeStudioEarlySig && entry.lastHomeStudioSig !== expectedHomeStudioEarlySig)
      : Boolean(entry.homeStudioScriptId || entry.homeStudioMounted);

    const chatExecVizAvailable = this._isChatExecVizEnabled(cfg) && this._hasChatExecVizFile();
    const expectedChatExecVizHash = chatExecVizAvailable && this.chatExecVizHash ? this.chatExecVizHash : '';
    const chatExecVizNeedsSync = chatExecVizAvailable
      ? !entry.chatExecVizScriptId ||
        !entry.chatExecVizHash ||
        Boolean(expectedChatExecVizHash && (entry.chatExecVizHash !== expectedChatExecVizHash || entry.chatExecVizScriptHash !== expectedChatExecVizHash))
      : Boolean(entry.chatExecVizScriptId || entry.chatExecVizHash);

    const memoryPanelAvailable = this._isMemoryPanelEnabled(cfg) && this._hasMemoryPanelFile();
    const expectedMemoryPanelHash = memoryPanelAvailable && this.memoryPanelHash ? this.memoryPanelHash : '';
    const memoryPanelNeedsSync = memoryPanelAvailable
      ? !entry.memoryPanelScriptId ||
        !entry.memoryPanelHash ||
        Boolean(expectedMemoryPanelHash && (entry.memoryPanelHash !== expectedMemoryPanelHash || entry.memoryPanelScriptHash !== expectedMemoryPanelHash))
      : Boolean(entry.memoryPanelScriptId || entry.memoryPanelHash);

    const now = Date.now();
    const hashMatches = !this.codeHash || entry.lastVerifiedCodeHash === this.codeHash;
    if (
      !force &&
      !needsBindingHeal &&
      !inlineDiffNeedsSync &&
      !mascotNeedsSync &&
      !homeStudioNeedsSync &&
      !chatExecVizNeedsSync &&
      !memoryPanelNeedsSync &&
      !entry.verifyDirty &&
      hashMatches &&
      entry.lastVerifyAt > 0 &&
      entry.healthyStreak > 0
    ) {
      const browserLive = Boolean(this.browserSession && !this.browserSession.closed);
      const backoffMs = browserLive
        ? Math.min(45000, 3000 * Math.pow(2, Math.min(4, entry.healthyStreak - 1)))
        : 6000;
      if (now - entry.lastVerifyAt < backoffMs) {
        return { alive: true, ready: true, isHostDom: true, skipped: true };
      }
    }

    try {
      if (!entry.mainFrameId) {
        await this._ensureMainFrameId(entry, 3000, 0);
      }
      if (entry.mainFrameId && hasCtxMap && !this._hasMainDefaultContext(entry)) {
        const lastResyncAt = Number(entry._lastRuntimeResyncAt) || 0;
        if (force || now - lastResyncAt >= 5000) {
          entry._lastRuntimeResyncAt = Date.now();
          await entry.session.send('Runtime.disable', {}, 2000).catch(() => {});
          await entry.session.send('Runtime.enable', {}, 2600).catch(() => {});
          await entry.session.send('Runtime.addBinding', { name: FREEZE_REPORT_BINDING }, 2000).catch(() => {});
          const resyncMemoryBinding = this.cdp?.MEMORY_BINDING || MEMORY_BINDING;
          if (resyncMemoryBinding && this._isMemoryPanelEnabled()) {
            await entry.session.send('Runtime.addBinding', { name: resyncMemoryBinding }, 2000).catch(() => {});
          }
          if (entry.hostDomVerified === true && entry.hostContextId == null) {
            entry.hostContextId = this._findCurrentMainDefaultContextId(entry);
          }
        }
      }

      const probe = await entry.session.evaluate(
        `(() => {
        const root = typeof document !== 'undefined' && document.documentElement;
        if (!root || document.readyState === 'loading') return { ready: false };
        const api = window.__agPrism;
        const isHostDom = Boolean(
          api ||
            (document.body &&
              document.body.classList &&
              (document.body.classList.contains('theme-standalone') || document.body.classList.contains('monaco-workbench'))) ||
            document.querySelector(
              '.agy-shell, .agy-home, [data-testid="aux-pane-split"], [data-testid="conversation-view"], [data-testid="agent-input-box"], [data-testid="model-selector-trigger"], .monaco-workbench'
            )
        );
        const st = api && typeof api.getState === 'function' ? api.getState() : null;
        const telMode = st?.cfg?.telemetryModule ?? st?.cfg?.telemetryPulse ?? 'auto';
        const omniMode = st?.cfg?.omniModule ?? st?.cfg?.omniViewer ?? 'on';
        const needTelCheck = Boolean(api && telMode !== 'off' && telMode !== false);
        const hasPulseBar = needTelCheck && Boolean(
          (typeof document.getElementById === 'function' &&
            (document.getElementById('ag-prism-pulse-bar') || document.getElementById('ag-pulse-status-bar'))) ||
            document.querySelector('[data-ag-prism-pulse-bar="true"], [data-ag-pulse-bar="true"]')
        );
        const isHome = needTelCheck && !hasPulseBar && Boolean(document.querySelector('.agy-home, [data-testid="home-greeting"]'));
        const hasModelBtn = needTelCheck && !hasPulseBar && !isHome && Boolean(document.querySelector('[data-testid="model-selector-trigger"]'));
        return {
          ready: true,
          isHostDom,
          href: (typeof location !== 'undefined' && location && typeof location.href === 'string') ? location.href : '',
          title: typeof document.title === 'string' ? document.title.slice(0, 200) : '',
          scopeAttr: root.getAttribute('data-ag-prism-scope') || '',
          prismAttr: root.getAttribute('data-ag-prism') || '',
          hasPrism: Boolean(api),
          hasUsageBridge: Boolean(window.__agPrismUsageBridge && typeof window.__agPrismUsageBridge.listSummaries === 'function'),
          hasOmniBridge: Boolean(window.__agPrismOmniBridge && typeof window.__agPrismOmniBridge.call === 'function'),
          hasOmniServerMeta: Boolean(window.__agPrismOmniServerMeta && window.__agPrismOmniServerMeta.baseUrl && window.__agPrismOmniServerMeta.token),
          hasOmni: Boolean(window.__agPrismOmni),
          omniMode,
          hasInlineDiff: Boolean(window.__agPrismInlineDiff && !window.__agPrismInlineDiff.getDebugState?.()?.destroyed),
          hasMascot: Boolean(window.__agDualMascotRig || globalThis.__agDualMascotRig),
          mascotCodeHash: String((window.__agDualMascotRig || globalThis.__agDualMascotRig)?.__prismCodeHash || ''),
          hasExecViz: Boolean(window.__agPrismExecViz || globalThis.__agPrismExecViz),
          hasExecVizCss: Boolean(document.getElementById('ag-prism-exec-viz-css')),
          execVizCodeHash: String(window.__agPrismExecVizHash || globalThis.__agPrismExecVizHash || ''),
          hasMemoryPanel: Boolean(window.__agPrismMemoryPanel || globalThis.__agPrismMemoryPanel),
          hasMemoryPanelCss: Boolean(document.getElementById('ag-prism-memory-panel-css')),
          memoryPanelCodeHash: String(window.__agPrismMemoryPanelHash || globalThis.__agPrismMemoryPanelHash || ''),
          hasHomeStudio: Boolean(
            (window.__agPrismHomeStudioPanel || globalThis.__agPrismHomeStudioPanel || window.__agHomeStudioPanel || globalThis.__agHomeStudioPanel) &&
              document.getElementById('ag-prism-home-studio-css')
          ),
          homeStudioCodeHash: String((window.__agPrismHomeStudioPanel || globalThis.__agPrismHomeStudioPanel || window.__agHomeStudioPanel || globalThis.__agHomeStudioPanel)?.__prismCodeHash || ''),
          needsHomeStudioChannel: Boolean(
            (st?.cfg?.homeLayout ?? st?.cfg?.homeMode ?? 'studio') === 'studio' &&
              st?.cfg?.homeStudio !== 'off' &&
              st?.cfg?.homeStudio !== false &&
              document.querySelector('.agy-home') &&
              !(
                (window.__agPrismHomeStudioPanel || globalThis.__agPrismHomeStudioPanel || window.__agHomeStudioPanel || globalThis.__agHomeStudioPanel) &&
                document.getElementById('ag-prism-home-studio-css')
              )
          ),
          hasSettingsUi: Boolean(document.querySelector('[role="dialog"]') || document.getElementById('ag-cs-settings-sec')),
          settingsCodeHash: String((window.__agPrismSettingsPanel || globalThis.__agPrismSettingsPanel)?.__prismCodeHash || ''),
          needsSettingsChannel: Boolean(
            (document.querySelector('[role="dialog"]') || document.getElementById('ag-cs-settings-sec')) &&
              (!window.__agPrismSettingsPanel ||
                !(window.__agCsLocales && window.__agCsLocales.__isFullLocales) ||
                !document.querySelector('#ag-prism-settings-v101-css:not([data-ag-fallback])'))
          ),
          codeHash: (api && api.codeHash) || '',
          hasLegacyCss: Boolean(document.getElementById('ag-claude-style-css')),
          needsDashboardSync: Boolean(api && telMode !== 'off' && telMode !== false && !isHome && hasModelBtn && !hasPulseBar),
        };
      })()`,
        false,
        2600
      );
      if (!probe || !probe.ready) return { alive: true, ready: false, isHostDom: true };
      if (probe.href) entry.url = probe.href;
      if (probe.title) entry.title = probe.title;
      if (probe.scopeAttr) {
        const probedScope = normalizeUsageScopeKey(probe.scopeAttr);
        if (probedScope && probedScope !== 'local') entry.detectedScopeKey = probedScope;
      }

      const omniBindingName = this.cdp?.OMNI_BINDING || OMNI_BINDING;
      const omniEnabled = this._isOmniEnabled(cfg) && probe.omniMode !== 'off' && probe.omniMode !== false;
      const hasClientOnDisk = omniEnabled && this._hasOmniClientFile();
      const needsOmniHeal =
        omniEnabled &&
        (!probe.hasOmniBridge ||
          !probe.hasOmniServerMeta ||
          (hasClientOnDisk && !probe.hasOmni));
      const needsOmniCleanup =
        !omniEnabled && Boolean(probe.hasOmni || entry.omniScriptId || entry.lastOmniExprHash);

      const needsInlineDiffHeal =
        inlineDiffAvailable &&
        !entry.inlineDiffSkipped &&
        (!probe.hasInlineDiff || !entry.inlineDiffScriptId || !entry.inlineDiffMounted);
      const needsInlineDiffCleanup =
        !inlineDiffAvailable && Boolean(probe.hasInlineDiff || entry.inlineDiffScriptId || entry.inlineDiffMounted);

      const mascotEnabled = this._isMascotEnabled(cfg);
      const hasMascotOnDisk = mascotEnabled && this._hasMascotFile();
      if (hasMascotOnDisk && !this.mascotExpr && typeof this.cdp.buildMascotChannelExpression === 'function') {
        this._buildMascotExprForConfig(cfg);
      }
      const expectedMascotHash = hasMascotOnDisk && this.mascotExpr ? this._getMascotExprHash(this.mascotExpr) : '';
      const expectedMascotSig = hasMascotOnDisk && this.mascotExpr ? `${this._getMascotCfgSig(cfg)}:${expectedMascotHash}` : '';
      const mascotHashMismatch = Boolean(
        this._hasStructuredExprHash() && expectedMascotHash && probe.mascotCodeHash !== expectedMascotHash
      );
      const mascotScriptStale = Boolean(!entry.mascotScriptId || (expectedMascotSig && entry.lastMascotScriptSig !== expectedMascotSig));
      const needsMascotHeal = hasMascotOnDisk && (!probe.hasMascot || mascotHashMismatch || mascotScriptStale);
      const needsMascotCleanup = !mascotEnabled && Boolean(probe.hasMascot || entry.mascotScriptId || entry.mascotMounted);

      const homeStudioEnabled = this._isHomeStudioEnabled(cfg);
      const hasHomeStudioOnDisk = homeStudioEnabled && this._hasHomeStudioFile();
      if (
        hasHomeStudioOnDisk &&
        (probe.needsHomeStudioChannel || probe.hasHomeStudio) &&
        !this.homeStudioExpr &&
        typeof this.cdp.buildHomeStudioChannelExpression === 'function'
      ) {
        this._buildHomeStudioExprForConfig(cfg);
      }
      const expectedHomeStudioHash = hasHomeStudioOnDisk && this.homeStudioExpr ? this._getHomeStudioExprHash(this.homeStudioExpr) : '';
      const expectedHomeStudioSig = hasHomeStudioOnDisk && this.homeStudioExpr ? `${this._getHomeStudioCfgSig(cfg)}:${expectedHomeStudioHash}` : '';
      const homeStudioHashMismatch = Boolean(
        this._hasStructuredExprHash() &&
          expectedHomeStudioHash &&
          probe.hasHomeStudio &&
          probe.homeStudioCodeHash !== expectedHomeStudioHash
      );
      const homeStudioScriptStale = Boolean(
        probe.hasHomeStudio && (!entry.homeStudioScriptId || (expectedHomeStudioSig && entry.lastHomeStudioScriptSig !== expectedHomeStudioSig))
      );
      const needsHomeStudioHeal = hasHomeStudioOnDisk && Boolean(probe.needsHomeStudioChannel || homeStudioHashMismatch || homeStudioScriptStale);
      const needsHomeStudioCleanup = !homeStudioEnabled && Boolean(probe.hasHomeStudio || entry.homeStudioScriptId || entry.homeStudioMounted);

      const chatExecVizEnabled = this._isChatExecVizEnabled(cfg);
      const hasChatExecVizOnDisk = chatExecVizEnabled && this._hasChatExecVizFile();
      const hasChatExecVizCssOnDisk = hasChatExecVizOnDisk && this._hasChatExecVizCssFile();
      if (hasChatExecVizOnDisk && !this.chatExecVizExpr) {
        this._ensureChatExecVizExpr(cfg);
      }
      const expectedChatExecVizProbeHash = hasChatExecVizOnDisk && this.chatExecVizHash ? this.chatExecVizHash : '';
      const chatExecVizHashMismatch = Boolean(
        this._hasStructuredExprHash() && expectedChatExecVizProbeHash && probe.execVizCodeHash !== expectedChatExecVizProbeHash
      );
      const chatExecVizScriptStale = Boolean(
        !entry.chatExecVizScriptId || (expectedChatExecVizProbeHash && entry.chatExecVizScriptHash !== expectedChatExecVizProbeHash)
      );
      const needsChatExecVizHeal =
        hasChatExecVizOnDisk &&
        (!probe.hasExecViz || (hasChatExecVizCssOnDisk && !probe.hasExecVizCss) || chatExecVizHashMismatch || chatExecVizScriptStale);
      const needsChatExecVizCleanup =
        !chatExecVizEnabled && Boolean(probe.hasExecViz || probe.hasExecVizCss || probe.execVizCodeHash || entry.chatExecVizScriptId || entry.chatExecVizHash);

      const memoryBindingName = this.cdp?.MEMORY_BINDING || MEMORY_BINDING;
      const memoryPanelEnabled = this._isMemoryPanelEnabled(cfg);
      const hasMemoryPanelOnDisk = memoryPanelEnabled && this._hasMemoryPanelFile();
      const hasMemoryPanelCssOnDisk = hasMemoryPanelOnDisk && this._hasMemoryPanelCssFile();
      if (hasMemoryPanelOnDisk && !this.memoryPanelExpr) {
        this._ensureMemoryPanelExpr(cfg);
      }
      const expectedMemoryPanelProbeHash = hasMemoryPanelOnDisk && this.memoryPanelHash ? this.memoryPanelHash : '';
      const memoryPanelHashMismatch = Boolean(
        this._hasStructuredExprHash() && expectedMemoryPanelProbeHash && probe.memoryPanelCodeHash !== expectedMemoryPanelProbeHash
      );
      const memoryPanelScriptStale = Boolean(
        !entry.memoryPanelScriptId || (expectedMemoryPanelProbeHash && entry.memoryPanelScriptHash !== expectedMemoryPanelProbeHash)
      );
      const needsMemoryPanelHeal =
        hasMemoryPanelOnDisk &&
        (!probe.hasMemoryPanel || (hasMemoryPanelCssOnDisk && !probe.hasMemoryPanelCss) || memoryPanelHashMismatch || memoryPanelScriptStale);
      const needsMemoryPanelCleanup =
        !memoryPanelEnabled && Boolean(probe.hasMemoryPanel || probe.hasMemoryPanelCss || probe.memoryPanelCodeHash || entry.memoryPanelScriptId || entry.memoryPanelHash);

      let healed = false;
      const mainCodeHashMismatch = Boolean(
        this._hasStructuredExprHash() && this.codeHash && probe.codeHash && probe.codeHash !== this.codeHash
      );
      if (
        (entry.hostDomVerified === false && probe.isHostDom) ||
        !probe.hasPrism ||
        !probe.hasUsageBridge ||
        probe.prismAttr !== this.cdp.PLUGIN_VERSION ||
        probe.hasLegacyCss ||
        mainCodeHashMismatch
      ) {
        healed = true;
        if (omniEnabled) {
          await this.ensureOmniServer().catch(() => null);
        }
        await entry.session.send('Runtime.addBinding', { name: this.cdp.SETTING_BINDING }, 2600).catch(() => {});
        await entry.session.send('Runtime.addBinding', { name: this.cdp.LEGACY_SETTING_BINDING }, 2600).catch(() => {});
        await entry.session.send('Runtime.addBinding', { name: METRICS_BINDING }, 2600).catch(() => {});
        await entry.session.send('Runtime.addBinding', { name: USAGE_BINDING }, 2600).catch(() => {});
        if (memoryBindingName && memoryPanelEnabled) {
          await entry.session.send('Runtime.addBinding', { name: memoryBindingName }, 2600).catch(() => {});
        }
        await entry.session.send('Runtime.addBinding', { name: FREEZE_REPORT_BINDING }, 2600).catch(() => {});
        if (inlineDiffAvailable) {
          await this._ensureInlineDiffBinding(entry, 2600, true);
        }
        if (omniEnabled) {
          await entry.session.send('Runtime.addBinding', { name: omniBindingName }, 2600).catch(() => {});
        }
        const expectedDocGen = entry.docGen;
        const healRes = await entry.session.evaluate(this.injectExpr, false, 4500);
        this._markHostDomVerified(entry, expectedDocGen, healRes?.status === 'ok');
        if (healRes && healRes.status === 'skipped-non-host') {
          if (entry.scriptId) {
            await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }).catch(() => {});
            entry.scriptId = null;
          }
          if (entry.omniScriptId) {
            await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId }).catch(() => {});
            entry.omniScriptId = null;
          }
          entry.lastOmniExprHash = '';
          if (entry.inlineDiffScriptId) {
            await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId }).catch(() => {});
            entry.inlineDiffScriptId = null;
          }
          await this._removeInlineDiffBinding(entry);
          entry.inlineDiffMounted = false;
          entry.inlineDiffSkipped = true;
          entry.lastInlineDiffHash = '';
          entry.lastInlineDiffScriptHash = '';
          await this._resetMascotEntryState(entry);
          await this._resetHomeStudioEntryState(entry);
          this._resetMdReaderEntryState(entry);
          await this._resetChatExecVizEntryState(entry);
          await this._resetMemoryPanelEntryState(entry);
          this._markTargetIgnored({ id: entry.pageId, webSocketDebuggerUrl: entry.wsUrl }, probe.href || entry.url);
          this._closeEntrySession(entry.session);
          this.sessions.delete(entry.wsUrl);
          this.log(`[↷] Detached & ignored deferred non-host target: ${this._formatSafeTargetLogLabel(entry)}`);
          return { alive: false, ready: true, isHostDom: false };
        }

        if (omniEnabled) {
          if (!this.omniExpr && this.omniServer && typeof this.cdp.buildOmniClientExpression === 'function') {
            const chOpts = this._getChannelCacheOpts(true);
            this._setOmniExpr(
              chOpts
                ? this.cdp.buildOmniClientExpression(this.omniServer.getServerInfo(), null, chOpts)
                : this.cdp.buildOmniClientExpression(this.omniServer.getServerInfo())
            );
            if (chOpts && this.running) this._scheduleBundleCacheFlush();
          }
          if (this.omniExpr) {
            if (!entry.omniScriptId) {
              const omniAdd = await entry.session
                .send('Page.addScriptToEvaluateOnNewDocument', { source: this.omniExpr })
                .catch(() => null);
              if (omniAdd && omniAdd.identifier) {
                entry.omniScriptId = omniAdd.identifier;
                entry.lastOmniExprHash = this._getOmniExprHash(this.omniExpr);
              }
            }
            await entry.session.evaluate(this.omniExpr, false, 3500).catch(() => {});
          }
        } else if (needsOmniCleanup) {
          if (entry.omniScriptId) {
            await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId }).catch(() => {});
            entry.omniScriptId = null;
          }
          entry.lastOmniExprHash = '';
          await entry.session.evaluate(this._buildOmniCleanupExpression(), false, 3500).catch(() => {});
        }

        if (inlineDiffAvailable) {
          if (!this.inlineDiffExpr && typeof this.cdp.buildInlineDiffInjectExpression === 'function') {
            this._buildInlineDiffExprForConfig(cfg);
          }
          if (this.inlineDiffExpr) {
            const inlineDiffHash = this._getInlineDiffExprHash(this.inlineDiffExpr);
            if (!entry.inlineDiffScriptId) {
              const inlineDiffAdd = await entry.session
                .send('Page.addScriptToEvaluateOnNewDocument', { source: this.inlineDiffExpr })
                .catch(() => null);
              if (inlineDiffAdd && inlineDiffAdd.identifier) {
                entry.inlineDiffScriptId = inlineDiffAdd.identifier;
                entry.lastInlineDiffScriptHash = inlineDiffHash;
              }
            }
            const evalRes = await entry.session.evaluate(this.inlineDiffExpr, false, 4500).catch(() => null);
            await this._recordInlineDiffEvalOutcome(entry, evalRes, inlineDiffHash);
          }
        } else if (needsInlineDiffCleanup) {
          if (entry.inlineDiffScriptId) {
            await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId }).catch(() => {});
            entry.inlineDiffScriptId = null;
          }
          await this._removeInlineDiffBinding(entry);
          await entry.session.evaluate(this._getInlineDiffCleanupExpression(), false, 3500).catch(() => {});
          entry.inlineDiffMounted = false;
          entry.inlineDiffSkipped = false;
          entry.lastInlineDiffHash = '';
          entry.lastInlineDiffScriptHash = '';
        }

        if ((mascotEnabled && needsMascotHeal) || (!mascotEnabled && needsMascotCleanup)) {
          await this._syncMascotOnEntry(entry, cfg, {
            enabled: mascotEnabled,
            probe,
            runCleanup: needsMascotCleanup,
          });
        }
        if ((homeStudioEnabled && (needsHomeStudioHeal || probe.needsHomeStudioChannel)) || (!homeStudioEnabled && needsHomeStudioCleanup)) {
          await this._syncHomeStudioOnEntry(entry, cfg, {
            enabled: homeStudioEnabled && hasHomeStudioOnDisk,
            probe,
            forceEval: Boolean(probe.needsHomeStudioChannel),
            runCleanup: needsHomeStudioCleanup,
          });
        }
        const settingsExprForHash =
          probe.needsSettingsChannel || probe.hasSettingsUi || probe.settingsCodeHash
            ? this._ensureSettingsExpr()
            : '';
        const needsSettingsHeal = Boolean(
          probe.needsSettingsChannel ||
            (settingsExprForHash &&
              this._hasStructuredExprHash() &&
              this.settingsHash &&
              (probe.hasSettingsUi || probe.settingsCodeHash) &&
              probe.settingsCodeHash !== this.settingsHash)
        );
        if (needsSettingsHeal) {
          await this._deliverSettingsChannelToEntry(entry);
        }
        if ((chatExecVizEnabled && needsChatExecVizHeal) || (!chatExecVizEnabled && needsChatExecVizCleanup)) {
          await this._deliverChatExecVizToEntry(entry, cfg, {
            forceEval: Boolean(chatExecVizEnabled && (!probe.hasExecViz || (hasChatExecVizCssOnDisk && !probe.hasExecVizCss) || chatExecVizHashMismatch)),
            runCleanup: needsChatExecVizCleanup,
          });
        }
        if ((memoryPanelEnabled && needsMemoryPanelHeal) || (!memoryPanelEnabled && needsMemoryPanelCleanup)) {
          await this._deliverMemoryPanelToEntry(entry, cfg, {
            forceEval: Boolean(memoryPanelEnabled && (!probe.hasMemoryPanel || (hasMemoryPanelCssOnDisk && !probe.hasMemoryPanelCss) || memoryPanelHashMismatch)),
            runCleanup: needsMemoryPanelCleanup,
          });
        }
        this.log(`[↻] Hot-healed window to Slate (agy-slate) v${this.cdp.PLUGIN_VERSION}: ${this._formatSafeTargetLogLabel(entry)}`);
      } else {
        if (needsOmniHeal) {
          healed = true;
          await this.ensureOmniServer().catch(() => null);
          await entry.session.send('Runtime.addBinding', { name: omniBindingName }, 2600).catch(() => {});
          if (!this.omniExpr && this.omniServer && typeof this.cdp.buildOmniClientExpression === 'function') {
            const chOpts = this._getChannelCacheOpts(true);
            this._setOmniExpr(
              chOpts
                ? this.cdp.buildOmniClientExpression(this.omniServer.getServerInfo(), null, chOpts)
                : this.cdp.buildOmniClientExpression(this.omniServer.getServerInfo())
            );
            if (chOpts && this.running) this._scheduleBundleCacheFlush();
          }
          if (this.omniExpr) {
            if (!entry.omniScriptId) {
              const omniAdd = await entry.session
                .send('Page.addScriptToEvaluateOnNewDocument', { source: this.omniExpr })
                .catch(() => null);
              if (omniAdd && omniAdd.identifier) {
                entry.omniScriptId = omniAdd.identifier;
                entry.lastOmniExprHash = this._getOmniExprHash(this.omniExpr);
              }
            }
            await entry.session.evaluate(this.omniExpr, false, 3500).catch(() => {});
          }
        } else if (needsOmniCleanup) {
          healed = true;
          if (entry.omniScriptId) {
            await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId }).catch(() => {});
            entry.omniScriptId = null;
          }
          entry.lastOmniExprHash = '';
          await entry.session.evaluate(this._buildOmniCleanupExpression(), false, 3500).catch(() => {});
        }

        if (needsInlineDiffHeal) {
          healed = true;
          await this._ensureInlineDiffBinding(entry, 2600, true);
          if (!this.inlineDiffExpr && typeof this.cdp.buildInlineDiffInjectExpression === 'function') {
            this._buildInlineDiffExprForConfig(cfg);
          }
          if (this.inlineDiffExpr) {
            const inlineDiffHash = this._getInlineDiffExprHash(this.inlineDiffExpr);
            if (!entry.inlineDiffScriptId) {
              const inlineDiffAdd = await entry.session
                .send('Page.addScriptToEvaluateOnNewDocument', { source: this.inlineDiffExpr })
                .catch(() => null);
              if (inlineDiffAdd && inlineDiffAdd.identifier) {
                entry.inlineDiffScriptId = inlineDiffAdd.identifier;
                entry.lastInlineDiffScriptHash = inlineDiffHash;
              }
            }
            if (!probe.hasInlineDiff || !entry.inlineDiffMounted) {
              const evalRes = await entry.session.evaluate(this.inlineDiffExpr, false, 4500).catch(() => null);
              await this._recordInlineDiffEvalOutcome(entry, evalRes, inlineDiffHash);
            }
          }
        } else if (needsInlineDiffCleanup) {
          healed = true;
          if (entry.inlineDiffScriptId) {
            await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId }).catch(() => {});
            entry.inlineDiffScriptId = null;
          }
          await this._removeInlineDiffBinding(entry);
          await entry.session.evaluate(this._getInlineDiffCleanupExpression(), false, 3500).catch(() => {});
          entry.inlineDiffMounted = false;
          entry.inlineDiffSkipped = false;
          entry.lastInlineDiffHash = '';
          entry.lastInlineDiffScriptHash = '';
        }

        if (needsMascotHeal || needsMascotCleanup) {
          healed = true;
          await this._syncMascotOnEntry(entry, cfg, {
            enabled: needsMascotHeal,
            probe,
            runCleanup: needsMascotCleanup,
          });
        }
        if (needsHomeStudioHeal || probe.needsHomeStudioChannel || needsHomeStudioCleanup) {
          healed = true;
          await this._syncHomeStudioOnEntry(entry, cfg, {
            enabled: homeStudioEnabled && hasHomeStudioOnDisk,
            probe,
            forceEval: Boolean(probe.needsHomeStudioChannel),
            runCleanup: needsHomeStudioCleanup,
          });
        }
        const settingsExprHeal =
          probe.needsSettingsChannel || probe.hasSettingsUi || probe.settingsCodeHash
            ? this._ensureSettingsExpr()
            : '';
        const needsSettingsHealOuter = Boolean(
          probe.needsSettingsChannel ||
            (settingsExprHeal &&
              this._hasStructuredExprHash() &&
              this.settingsHash &&
              (probe.hasSettingsUi || probe.settingsCodeHash) &&
              probe.settingsCodeHash !== this.settingsHash)
        );
        if (needsSettingsHealOuter) {
          healed = true;
          await this._deliverSettingsChannelToEntry(entry);
        }
        if (needsChatExecVizHeal || needsChatExecVizCleanup) {
          healed = true;
          await this._deliverChatExecVizToEntry(entry, cfg, {
            forceEval: Boolean(chatExecVizEnabled && (!probe.hasExecViz || (hasChatExecVizCssOnDisk && !probe.hasExecVizCss) || chatExecVizHashMismatch)),
            runCleanup: needsChatExecVizCleanup,
          });
        }
        if (needsMemoryPanelHeal || needsMemoryPanelCleanup) {
          healed = true;
          await this._deliverMemoryPanelToEntry(entry, cfg, {
            forceEval: Boolean(memoryPanelEnabled && (!probe.hasMemoryPanel || (hasMemoryPanelCssOnDisk && !probe.hasMemoryPanelCss) || memoryPanelHashMismatch)),
            runCleanup: needsMemoryPanelCleanup,
          });
        }
        if (probe.needsDashboardSync) {
          healed = true;
          await entry.session
            .evaluate(
              `(() => {
                const cfg = window.__agPrism?.getState?.()?.cfg || {};
                window.__agPrismTelemetry?.sync?.(cfg);
                return true;
              })()`,
              false,
              2200
            )
            .catch(() => {});
        }
      }
      entry.lastVerifyAt = Date.now();
      entry.verifyDirty = false;
      entry.lastVerifiedCodeHash = this.codeHash || '';
      entry.healthyStreak = healed ? 0 : Math.min(8, (entry.healthyStreak || 0) + 1);
      return { alive: true, ready: true, isHostDom: Boolean(probe.isHostDom), href: probe.href || '' };
    } catch {
      this._closeEntrySession(entry.session);
      this.sessions.delete(entry.wsUrl);
      return { alive: false, ready: false, isHostDom: false };
    }
  }

  closeBrowserDiscovery() {
    this._browserDiscoverySubscribed = false;
    this._lastListPagesAt = 0;
    if (this._discoverTimer) {
      clearTimeout(this._discoverTimer);
      this._discoverTimer = null;
    }
    if (this.browserSession) {
      const bs = this.browserSession;
      this.browserSession = null;
      this.browserPort = null;
      for (const [key, entry] of [...this.sessions.entries()]) {
        const s = entry?.session;
        if (s && s.sessionId && (!s.parent || s.parent === bs)) {
          s._detachedRemotely = true;
          if (typeof s.detachLocal === 'function') {
            s.detachLocal();
          }
          if (this.sessions.get(key) === entry) {
            this.sessions.delete(key);
          }
        }
      }
      try {
        bs.close();
      } catch {}
    }
  }

  scheduleImmediateTick(delayMs = 45) {
    if (!this.running) return;
    if (this.busy) {
      this._pendingTick = true;
      return;
    }
    if (this._discoverTimer) clearTimeout(this._discoverTimer);
    this._discoverTimer = setTimeout(() => {
      this._discoverTimer = null;
      if (this.running) void this.tick();
    }, delayMs);
    if (this._discoverTimer && typeof this._discoverTimer.unref === 'function') {
      this._discoverTimer.unref();
    }
  }

  async ensureBrowserDiscovery(port) {
    if (!this.running || !port || typeof this.cdp.getBrowserWsUrl !== 'function') return;
    if (this.browserSession && !this.browserSession.closed && this.browserPort === port) return;
    this.closeBrowserDiscovery();
    try {
      const browserWs = await this.cdp.getBrowserWsUrl(port);
      if (!browserWs || !this.running) return;
      const bSession = await this.cdp.CdpSession.connect(browserWs, 1800);
      if (!this.running) {
        bSession.close();
        return;
      }
      this.browserSession = bSession;
      this.browserPort = port;
      this._browserDiscoverySubscribed = false;
      bSession.onClose = () => {
        for (const entry of this.sessions.values()) {
          if (entry?.session?.sessionId && (!entry.session.parent || entry.session.parent === bSession)) {
            entry.session._detachedRemotely = true;
            if (typeof entry.session.detachLocal === 'function') {
              entry.session.detachLocal();
            }
          }
        }
        if (this.browserSession === bSession) {
          this.browserSession = null;
          this.browserPort = null;
          this._browserDiscoverySubscribed = false;
          this._lastListPagesAt = 0;
        }
      };
      const onTargetEvent = (params) => {
        const info = params?.targetInfo;
        if (!info || info.type !== 'page') return;
        const tid = info.targetId || info.id || '';
        for (const existing of this.sessions.values()) {
          if (tid && existing.pageId === tid) {
            if (typeof info.title === 'string' && info.title && info.title !== existing.title) {
              existing.title = info.title;
              const titleScope = extractScopeKeyFromTitle(info.title);
              if (titleScope && titleScope !== existing.detectedScopeKey) {
                existing.detectedScopeKey = titleScope;
                existing._usageScopeVerified = false;
              }
            }
            if (typeof info.url === 'string' && info.url && info.url !== existing.url) {
              const prevUrl = String(existing.url || '');
              const nextUrl = info.url;
              let sameOrigin = false;
              let sameProject = false;
              try {
                const uPrev = new URL(prevUrl);
                const uNext = new URL(nextUrl);
                const prevOrigin = uPrev.origin;
                const nextOrigin = uNext.origin;
                const prevProj = uPrev.searchParams.get('project') || '';
                const nextProj = uNext.searchParams.get('project') || '';
                sameOrigin = Boolean(prevOrigin && prevOrigin === nextOrigin && /^https?:$/i.test(uNext.protocol));
                sameProject = sameOrigin && prevProj === nextProj;
              } catch {}
              existing.url = nextUrl;
              if (!sameProject) {
                existing.detectedScopeKey = '';
                existing._usageScopeVerified = false;
              }
              existing.verifyDirty = true;
              if (
                sameOrigin &&
                this.codeHash &&
                existing.lastVerifiedCodeHash === this.codeHash &&
                (existing.healthyStreak || 0) > 0
              ) {
                this.scheduleImmediateTick(900);
              } else {
                existing.healthyStreak = 0;
                this.scheduleImmediateTick(45);
              }
            }
            return;
          }
        }
        if (!this._isEligibleDaemonTarget({ ...info, id: tid, webSocketDebuggerUrl: 'ws://check' })) return;
        this._forceListPagesNextTick = true;
        this.scheduleImmediateTick(45);
      };
      bSession.on('Target.targetCreated', onTargetEvent);
      bSession.on('Target.targetInfoChanged', onTargetEvent);
      bSession.on('Target.targetDestroyed', (params) => {
        const tid = String(params?.targetId || '').trim();
        if (!tid) return;
        for (const existing of this.sessions.values()) {
          if (existing && existing.pageId === tid) {
            this._forceListPagesNextTick = true;
            this.scheduleImmediateTick(45);
            break;
          }
        }
      });
      const subOk = await bSession
        .send('Target.setDiscoverTargets', { discover: true }, 1500)
        .then(() => true)
        .catch(() => false);
      if (this.browserSession === bSession && !bSession.closed && subOk) {
        this._browserDiscoverySubscribed = true;
      }
    } catch {}
  }

  async detachAll(cleanPageDom = false) {
    const entries = [...this.sessions.values()];
    await Promise.allSettled(
      entries.map(async (entry) => {
        try {
          if (entry.scriptId && !entry.session.closed) {
            await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }).catch(() => {});
          }
          if (entry.omniScriptId && !entry.session.closed) {
            await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId }).catch(() => {});
          }
          if (entry.inlineDiffScriptId && !entry.session.closed) {
            await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId }).catch(() => {});
          }
          await this._removeInlineDiffBinding(entry);
          entry.inlineDiffScriptId = null;
          entry.inlineDiffMounted = false;
          entry.lastInlineDiffHash = '';
          entry.lastInlineDiffScriptHash = '';
          await this._resetMascotEntryState(entry);
          await this._resetHomeStudioEntryState(entry);
          const hadMdReader = Boolean(entry.mdReaderHash);
          this._resetMdReaderEntryState(entry);
          const hadChatExecViz = Boolean(entry.chatExecVizHash || entry.chatExecVizScriptId);
          await this._resetChatExecVizEntryState(entry);
          const hadMemoryPanel = Boolean(entry.memoryPanelHash || entry.memoryPanelScriptId);
          await this._resetMemoryPanelEntryState(entry);
          const detachMemBinding = this.cdp?.MEMORY_BINDING || MEMORY_BINDING;
          if (detachMemBinding && !entry.session.closed) {
            await entry.session.send('Runtime.removeBinding', { name: detachMemBinding }, 2000).catch(() => {});
          }
          if (cleanPageDom && !entry.session.closed) {
            if (hadMdReader) {
              await entry.session.evaluate(this._getMdReaderCleanupExpression()).catch(() => {});
            }
            if (hadChatExecViz) {
              await entry.session.evaluate(this._getChatExecVizCleanupExpression()).catch(() => {});
            }
            if (hadMemoryPanel) {
              await entry.session.evaluate(this._getMemoryPanelCleanupExpression()).catch(() => {});
            }
            await entry.session.evaluate(this.cdp.REMOVE_EXPRESSION).catch(() => {});
          }
        } catch {}
        this._closeEntrySession(entry.session);
      })
    );
    this.sessions.clear();
    this.closeBrowserDiscovery();
  }

  // ── Shortcut Sync, Relaunch Guard & Main Tick Loop ─────────────────────────
  _isRelaunchGuardAllowed() {
    if (this._relaunchHooks) return true;
    if (isAutomatedTestRuntime()) return false;
    if (process.env.PRISM_NO_RELAUNCH_PROMPT === '1') return false;
    if (this.overridePort) return false;
    return true;
  }

  _readDiskRawConfig() {
    try {
      const cfgPath = path.join(this.rootDir, 'config.json');
      if (!fs.existsSync(cfgPath)) return {};
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8')) || {};
    } catch {
      return {};
    }
  }

  _resetShortcutBackoff(reason = '') {
    const hadBackoff = Boolean(this._shortcutAllClean || this._lastShortcutCheckAt > 0);
    this._shortcutAllClean = false;
    this._lastShortcutCheckAt = 0;
    if (reason && hadBackoff) {
      this.log(`[shortcut-guard] Reset shortcut backoff (${reason})`);
    }
  }

  _maybeSyncShortcuts(force = false, opts = null) {
    if (!this._isRelaunchGuardAllowed()) return null;
    if (process.env.PRISM_DISABLE_SHORTCUT_SYNC === '1' && !this._relaunchHooks?.syncShortcuts) return null;
    if (this._shortcutSyncInFlight) {
      if (force) this._shortcutForcePending = true;
      return null;
    }
    const now = Date.now();
    const hasActivePort =
      opts && typeof opts.hasActivePort === 'boolean' ? opts.hasActivePort : Boolean(this._hasActiveCdpPort);
    const effectiveIntervalMs =
      this._shortcutAllClean && hasActivePort
        ? this._shortcutBackoffIntervalMs
        : this.shortcutCheckIntervalMs;
    if (!force && this._lastShortcutCheckAt > 0 && now - this._lastShortcutCheckAt < effectiveIntervalMs) {
      return null;
    }
    const onDone = (res) => {
      if (res && !res.error) {
        this._lastShortcutCheckAt = Date.now();
        const patchedLen = Array.isArray(res.patched) ? res.patched.length : 0;
        const skippedLen = Array.isArray(res.skipped) ? res.skipped.length : 0;
        const alreadyLen = Array.isArray(res.alreadySet) ? res.alreadySet.length : 0;
        const matched = Number(res.matched || 0);
        this._shortcutAllClean =
          patchedLen === 0 && skippedLen === 0 && (alreadyLen > 0 || matched === 0);
      } else {
        this._shortcutAllClean = false;
      }
      if (res && Array.isArray(res.patched) && res.patched.length > 0) {
        this.log(`[shortcut-guard] Ensured --remote-debugging-port=0 on ${res.patched.length} shortcut(s)`);
      }
      return res;
    };
    const onFinally = () => {
      this._shortcutSyncInFlight = false;
      if (this._shortcutForcePending && this.running) {
        this._shortcutForcePending = false;
        void this._maybeSyncShortcuts(true);
      }
    };
    try {
      if (typeof this._relaunchHooks?.syncShortcuts === 'function') {
        const res = this._relaunchHooks.syncShortcuts({ pluginDir: this.rootDir });
        if (res && typeof res.then === 'function') {
          this._shortcutSyncInFlight = true;
          return res.then(onDone).catch(() => null).finally(onFinally);
        }
        return onDone(res);
      }
      if (typeof this.cdp.ensureAntigravityShortcutsCdpFlagAsync === 'function') {
        this._shortcutSyncInFlight = true;
        return this.cdp
          .ensureAntigravityShortcutsCdpFlagAsync({ pluginDir: this.rootDir })
          .then(onDone)
          .catch(() => null)
          .finally(onFinally);
      }
      if (typeof this.cdp.ensureAntigravityShortcutsCdpFlag === 'function') {
        return onDone(this.cdp.ensureAntigravityShortcutsCdpFlag({ pluginDir: this.rootDir }));
      }
      return null;
    } catch {
      this._shortcutSyncInFlight = false;
      return null;
    }
  }

  async _handleMissingCdpPort() {
    this._hasActiveCdpPort = false;
    this._shortcutAllClean = false;
    if (!this.running || !this.timer || this._promptInFlight) return;
    if (!this._isRelaunchGuardAllowed()) return;

    const now = Date.now();
    if (this._noPortSinceMs <= 0) {
      this._noPortSinceMs = now;
    }
    this._maybeSyncShortcuts(false, { hasActivePort: false });

    if (now - this._noPortSinceMs < this.noPortRelaunchThresholdMs) {
      return;
    }

    const rawCfg = this._readDiskRawConfig();
    if (rawCfg.autoPromptCdpRelaunch === false) {
      return;
    }

    const detectFn =
      typeof this._relaunchHooks?.detectHost === 'function'
        ? this._relaunchHooks.detectHost
        : typeof this.cdp.detectRunningAntigravityHost === 'function'
        ? () => this.cdp.detectRunningAntigravityHost()
        : null;
    if (!detectFn) return;

    const minDetectIntervalMs = this._noCdpPromptedPid > 0 ? 60000 : 10000;
    if (this._lastNoCdpDetectAt > 0 && now - this._lastNoCdpDetectAt < minDetectIntervalMs) {
      return;
    }
    this._lastNoCdpDetectAt = now;

    const host = await detectFn();
    if (!this.running) return;
    if (!host || !host.pid) {
      this._noPortSinceMs = Date.now();
      this._noCdpPromptedPid = 0;
      return;
    }

    if (this._noCdpPromptedPid > 0 && host.pid !== this._noCdpPromptedPid) {
      this._noCdpPromptedPid = 0;
    }

    if (host.pid !== this._lastObservedHostPid) {
      this._lastObservedHostPid = host.pid;
      this._shortcutAllClean = false;
      this._maybeSyncShortcuts(true);
    }

    if (host.hasDebugPortSwitch) {
      return;
    }

    const hostAgeMs = host.startMs > 0 ? Math.max(0, Date.now() - host.startMs) : now - this._noPortSinceMs;
    if (hostAgeMs < this.noPortRelaunchThresholdMs) {
      return;
    }

    const extraDirs = Array.isArray(this._relaunchHooks?.stateExtraDirs) ? this._relaunchHooks.stateExtraDirs : [];
    const alreadyPrompted =
      typeof this.cdp.hasRelaunchBeenPromptedForHost === 'function'
        ? this.cdp.hasRelaunchBeenPromptedForHost(this.rootDir, host.pid, host.startMs, extraDirs)
        : false;
    if (alreadyPrompted) {
      this._noCdpPromptedPid = host.pid;
      return;
    }

    this._promptInFlight = true;
    try {
      this._noCdpPromptedPid = host.pid;
      if (typeof this.cdp.recordRelaunchPromptState === 'function') {
        this.cdp.recordRelaunchPromptState(this.rootDir, host.pid, host.startMs, 'prompted', extraDirs);
      }
      this.log(`[relaunch-guard] Host pid=${host.pid} running without CDP port; prompting user once`);
      const lang = rawCfg.language || rawCfg.lang || 'auto';
      const promptFn =
        typeof this._relaunchHooks?.promptUser === 'function'
          ? this._relaunchHooks.promptUser
          : typeof this.cdp.promptUserForHostRelaunch === 'function'
          ? (o) => this.cdp.promptUserForHostRelaunch(o)
          : async () => false;
      const confirmed = await promptFn({ lang, host });
      this._lastNoCdpDetectAt = Date.now();
      if (!this.running) return;
      if (!confirmed) {
        if (typeof this.cdp.recordRelaunchPromptState === 'function') {
          this.cdp.recordRelaunchPromptState(this.rootDir, host.pid, host.startMs, 'no', extraDirs);
        }
        this.log(`[relaunch-guard] User declined immediate relaunch for pid=${host.pid}; shortcuts ready for next launch`);
        return;
      }
      const portNow = discoverActivePort(this.overridePort, this.portFile);
      if (portNow) {
        this._noPortSinceMs = 0;
        this._lastNoCdpDetectAt = 0;
        this._noCdpPromptedPid = 0;
        return;
      }
      if (typeof this.cdp.recordRelaunchPromptState === 'function') {
        this.cdp.recordRelaunchPromptState(this.rootDir, host.pid, host.startMs, 'yes', extraDirs);
      }
      const spawnFn =
        typeof this._relaunchHooks?.spawnRelaunch === 'function'
          ? this._relaunchHooks.spawnRelaunch
          : typeof this.cdp.spawnDetachedHostRelaunchHelper === 'function'
          ? (t) => this.cdp.spawnDetachedHostRelaunchHelper(t)
          : () => ({ spawned: false });
      const spawnRes = await spawnFn({
        hostPid: host.pid,
        exePath: host.exePath || '',
        pluginDir: this.rootDir,
      });
      this.log(
        `[relaunch-guard] Triggered detached relaunch helper for pid=${host.pid} (spawned=${Boolean(spawnRes?.spawned)}, method=${spawnRes?.method || 'custom'})`
      );
    } finally {
      this._promptInFlight = false;
    }
  }

  async tick() {
    if (!this.running) return { attached: this.sessions.size };
    if (this.busy) {
      this._pendingTick = true;
      return { attached: this.sessions.size };
    }
    this.busy = true;
    this._pendingTick = false;
    try {
      if (!this.isCurrentOwner()) {
        await this.stop(false);
        return { attached: 0, superseded: true };
      }

      if (!this.enabledCheck()) {
        this._noPortSinceMs = 0;
        this._lastNoCdpDetectAt = 0;
        this._noCdpPromptedPid = 0;
        this._hasActiveCdpPort = false;
        if (this.sessions.size > 0 || this.browserSession) {
          await this.detachAll(true);
        }
        return { attached: 0, disabled: true };
      }

      const port = discoverActivePort(this.overridePort, this.portFile);
      if (!port) {
        this._hasActiveCdpPort = false;
        this._resetShortcutBackoff('no-port');
        if (this.sessions.size === 0 && this._prevAttachedCount > 0) {
          this._disconnectedAllSessions = true;
          this._prevAttachedCount = 0;
        }
        await this._handleMissingCdpPort();
        return { attached: 0, port: null };
      }

      const now = Date.now();
      const canSkipListPoll =
        this.timer != null &&
        Boolean(this.browserSession && !this.browserSession.closed && this._browserDiscoverySubscribed) &&
        this.browserPort === port &&
        this.sessions.size > 0 &&
        !this._forceListPagesNextTick &&
        this._lastListPagesAt > 0 &&
        now - this._lastListPagesAt < this._listPagesFallbackIntervalMs;

      if (canSkipListPoll) {
        this._noPortSinceMs = 0;
        this._lastNoCdpDetectAt = 0;
        this._noCdpPromptedPid = 0;
        this._hasActiveCdpPort = true;
        this._maybeSyncShortcuts(false, { hasActivePort: true });

        const liveEntries = [];
        for (const [wsUrl, entry] of this.sessions.entries()) {
          if (entry.session.closed) {
            this.sessions.delete(wsUrl);
            continue;
          }
          liveEntries.push(entry);
        }

        if (liveEntries.length > 0) {
          await Promise.allSettled(liveEntries.map((entry) => this.verifyAndHealEntry(entry)));
          if (this.sessions.size === 0 && this._prevAttachedCount > 0) {
            this._disconnectedAllSessions = true;
          }
          this._prevAttachedCount = this.sessions.size;
          if (this._isTelemetryDisabled()) {
            this._releaseIdleTelemetry(true);
          } else {
            this._releaseIdleTelemetry(false);
          }
          return {
            attached: this.sessions.size,
            port,
            pages: [...this.sessions.values()].map((e) => this._formatSafeTargetLogLabel(e)),
            skippedListPoll: true,
          };
        }
        if (this._prevAttachedCount > 0) {
          this._disconnectedAllSessions = true;
          this._prevAttachedCount = 0;
        }
      }

      let rawPages = [];
      try {
        rawPages = await this.cdp.listPages(port);
        this._lastListPagesAt = Date.now();
        this._forceListPagesNextTick = false;
      } catch {
        this._hasActiveCdpPort = false;
        this._resetShortcutBackoff('port-unreachable');
        this.closeBrowserDiscovery();
        if (this.sessions.size === 0) {
          if (this._prevAttachedCount > 0) {
            this._disconnectedAllSessions = true;
            this._prevAttachedCount = 0;
          }
          await this._handleMissingCdpPort();
        }
        return { attached: this.sessions.size, port, unreachable: true };
      }

      this._noPortSinceMs = 0;
      this._lastNoCdpDetectAt = 0;
      this._noCdpPromptedPid = 0;
      const hadActiveCdpPort = Boolean(this._hasActiveCdpPort);
      this._hasActiveCdpPort = true;
      const prevActivePort = this._lastActiveCdpPort;
      const portChanged = prevActivePort !== null && prevActivePort !== port;
      this._lastActiveCdpPort = port;
      const prevSessionCount = this.sessions.size;
      const canRunShortcutSync = Boolean(this.timer || typeof this._relaunchHooks?.syncShortcuts === 'function');
      let forcedShortcutSyncThisTick = false;
      if (portChanged) {
        this._resetShortcutBackoff(`port-changed:${prevActivePort}->${port}`);
        if (canRunShortcutSync) {
          forcedShortcutSyncThisTick = true;
          this._maybeSyncShortcuts(true, { hasActivePort: true });
        }
      } else if (this.timer) {
        this._maybeSyncShortcuts(false, { hasActivePort: true });
      }

      if (this.browserSession && this.browserPort && this.browserPort !== port) {
        this.closeBrowserDiscovery();
      }
      if (this.timer) {
        await this.ensureBrowserDiscovery(port);
      }

      const eligible = rawPages.filter((t) => this._isEligibleDaemonTarget(t));
      const activeUrls = new Set(eligible.map((t) => this._resolveTargetSessionKey(t)).filter(Boolean));

      for (const [wsUrl, entry] of this.sessions.entries()) {
        if (entry.session.closed) {
          this.sessions.delete(wsUrl);
          continue;
        }
        if (!activeUrls.has(wsUrl)) {
          const check = await this.verifyAndHealEntry(entry, true);
          if (check && check.alive && (!check.ready || check.isHostDom)) {
            continue;
          }
          if (!entry.session.closed) {
            if (entry.scriptId) {
              await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }).catch(() => {});
            }
            if (entry.omniScriptId) {
              await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId }).catch(() => {});
            }
            if (entry.inlineDiffScriptId) {
              await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId }).catch(() => {});
              entry.inlineDiffScriptId = null;
            }
            await this._removeInlineDiffBinding(entry);
            entry.inlineDiffMounted = false;
            entry.lastInlineDiffHash = '';
            entry.lastInlineDiffScriptHash = '';
            await this._resetMascotEntryState(entry);
            await this._resetHomeStudioEntryState(entry);
            if (entry.mdReaderHash) {
              await entry.session.evaluate(this._getMdReaderCleanupExpression()).catch(() => {});
            }
            this._resetMdReaderEntryState(entry);
            const hadChatExecViz = Boolean(entry.chatExecVizHash || entry.chatExecVizScriptId);
            await this._resetChatExecVizEntryState(entry);
            if (hadChatExecViz) {
              await entry.session.evaluate(this._getChatExecVizCleanupExpression()).catch(() => {});
            }
            const hadMemoryPanel = Boolean(entry.memoryPanelHash || entry.memoryPanelScriptId);
            await this._resetMemoryPanelEntryState(entry);
            const staleMemBinding = this.cdp?.MEMORY_BINDING || MEMORY_BINDING;
            if (staleMemBinding) {
              await entry.session.send('Runtime.removeBinding', { name: staleMemBinding }, 2000).catch(() => {});
            }
            if (hadMemoryPanel) {
              await entry.session.evaluate(this._getMemoryPanelCleanupExpression()).catch(() => {});
            }
            await entry.session.evaluate(this.cdp.REMOVE_EXPRESSION).catch(() => {});
          }
          this._closeEntrySession(entry.session);
          this.sessions.delete(wsUrl);
        }
      }

      if (!this.injectExpr) this.rebuildBundle();

      await Promise.allSettled(
        eligible.map((target) => {
          const key = this._resolveTargetSessionKey(target);
          if (!key || !this.sessions.has(key)) {
            return this.attachTarget(target);
          }
          return this.verifyAndHealEntry(this.sessions.get(key));
        })
      );

      const nowAttachedCount = this.sessions.size;
      if (nowAttachedCount === 0) {
        if (this._prevAttachedCount > 0 || prevSessionCount > 0) {
          this._disconnectedAllSessions = true;
        }
      } else {
        const recoveredFromAllDisconnected = this._disconnectedAllSessions;
        const recoveredFromZero = prevSessionCount === 0 && this._lastShortcutCheckAt > 0;
        if (recoveredFromAllDisconnected) {
          this._disconnectedAllSessions = false;
        }
        if ((recoveredFromAllDisconnected || recoveredFromZero) && !forcedShortcutSyncThisTick) {
          if (portChanged || !hadActiveCdpPort || !this._shortcutAllClean) {
            this._resetShortcutBackoff(
              recoveredFromAllDisconnected ? 'all-windows-reconnected' : 'active-windows-recovered-from-zero'
            );
            if (canRunShortcutSync) {
              this._maybeSyncShortcuts(true, { hasActivePort: true });
            }
          }
        }
      }
      this._prevAttachedCount = nowAttachedCount;

      if (this._isTelemetryDisabled()) {
        this._releaseIdleTelemetry(true);
      } else {
        this._releaseIdleTelemetry(false);
      }

      return { attached: this.sessions.size, port, pages: eligible.map((p) => this._formatSafeTargetLogLabel(p)) };
    } finally {
      this.busy = false;
      if (this._pendingTick && this.running) {
        this._pendingTick = false;
        this.scheduleImmediateTick(40);
      }
    }
  }

  // ── Single-Instance Lock & Lifecycle ───────────────────────────────────────
  _verifyLiveDaemonPid(prevPid, { verifyPid = null, inspectCommandLine = null, inspectProcess = null } = {}) {
    if (!Number.isInteger(prevPid) || prevPid <= 0 || prevPid === process.pid || !isPidAlive(prevPid)) {
      return false;
    }
    const customVerifier =
      typeof verifyPid === 'function'
        ? verifyPid
        : typeof this._daemonPidVerifier === 'function'
        ? this._daemonPidVerifier
        : null;
    if (customVerifier) {
      return Boolean(customVerifier(prevPid, this.pidFile));
    }
    if (typeof this.cdp?.isExpectedDaemonProcess === 'function') {
      const isDefaultVerifier =
        this.cdp.isExpectedDaemonProcess === this._loadedCdpVerifier ||
        this.cdp.isExpectedDaemonProcess === defaultCdp.isExpectedDaemonProcess;
      if (!isDefaultVerifier) {
        return Boolean(this.cdp.isExpectedDaemonProcess(prevPid, this.pidFile));
      }
      const hasUnifiedProbe =
        typeof inspectProcess === 'function' || typeof this.cdp.inspectProcessSync === 'function';
      const procInfo =
        typeof inspectProcess === 'function'
          ? inspectProcess(prevPid)
          : typeof this.cdp.inspectProcessSync === 'function'
          ? this.cdp.inspectProcessSync(prevPid)
          : null;
      const cdpVerified = hasUnifiedProbe
        ? Boolean(this.cdp.isExpectedDaemonProcess(prevPid, { procInfo, lockFile: this.pidFile }))
        : Boolean(this.cdp.isExpectedDaemonProcess(prevPid, this.pidFile));
      if (!cdpVerified) return false;
      const cmd =
        typeof inspectCommandLine === 'function'
          ? inspectCommandLine(prevPid)
          : hasUnifiedProbe
          ? procInfo?.commandLine || ''
          : queryProcessCommandLineSync(prevPid);
      return isObsidianPrismDaemonCommandLine(cmd);
    }
    return false;
  }

  stopExistingDaemon({ verifyPid = null, inspectCommandLine = null, inspectProcess = null, killProcess = null } = {}) {
    try {
      if (!this.pidFile) return false;
      let pidStat;
      try {
        pidStat = fs.lstatSync(this.pidFile);
      } catch {
        return false;
      }
      if (pidStat.isSymbolicLink() || !pidStat.isFile()) return false;

      const prevPid =
        typeof this.cdp?.readPidFromLockFile === 'function'
          ? this.cdp.readPidFromLockFile(this.pidFile)
          : (() => {
              const raw = fs.readFileSync(this.pidFile, 'utf8').trim();
              if (/^\d+$/.test(raw)) return parseInt(raw, 10);
              return Number(JSON.parse(raw)?.pid);
            })();
      const safeToKill = this._verifyLiveDaemonPid(prevPid, { verifyPid, inspectCommandLine, inspectProcess });
      if (!safeToKill) return false;
      const killer = typeof killProcess === 'function' ? killProcess : (pid) => process.kill(pid);
      try {
        killer(prevPid);
        return true;
      } catch {
        return false;
      }
    } catch {
      return false;
    }
  }

  claimOwnership({ forceReplace = this.forceReplace, exitFn = null } = {}) {
    if (!forceReplace && this.pidFile) {
      try {
        const st = fs.lstatSync(this.pidFile);
        if (!st.isSymbolicLink() && st.isFile()) {
          const raw = fs.readFileSync(this.pidFile, 'utf8').trim();
          const meta = raw.startsWith('{') ? JSON.parse(raw) : null;
          const prevPid = Number(meta?.pid);
          const curVer = String(this.cdp?.PLUGIN_VERSION || '');
          const lockVer = String(meta?.version || '');
          const normPath = (p) => {
            const r = path.resolve(String(p || ''));
            return process.platform === 'win32' ? r.toLowerCase() : r;
          };
          const sameRoot = Boolean(meta?.rootDir && normPath(meta.rootDir) === normPath(this.rootDir));
          const sameVer = Boolean(curVer && lockVer && lockVer === curVer);
          if (sameRoot && sameVer && this._verifyLiveDaemonPid(prevPid)) {
            if (typeof exitFn === 'function' || isAutomatedTestRuntime()) {
              this.log(
                `[boot] Incumbent PrismDaemon already active (pid=${prevPid}, version=${curVer}); exiting without fratricide`
              );
              const exit = typeof exitFn === 'function' ? exitFn : (code) => process.exit(code);
              exit(0);
              return false;
            }
            this.log(`[i] Incumbent PrismDaemon already active (PID ${prevPid}); entering standby watcher`);
            return { standby: true, incumbentPid: prevPid };
          }
        }
      } catch {}
    }
    this.stopExistingDaemon();
    this._ownerFileCache = null;
    try {
      try {
        const st = fs.lstatSync(this.pidFile);
        if (st.isSymbolicLink()) return false;
      } catch (err) {
        if (err && err.code !== 'ENOENT') return false;
      }
      writeFileAtomicSync(
        this.pidFile,
        JSON.stringify({
          pid: process.pid,
          token: this.ownerToken,
          startedAt: Date.now(),
          rootDir: this.rootDir,
          version: this.cdp?.PLUGIN_VERSION || '',
        }),
        { mode: 0o600 }
      );
      this._ownerFileCache = null;
    } catch {}
    return true;
  }

  isCurrentOwner() {
    try {
      let st;
      try {
        st = fs.statSync(this.pidFile);
      } catch {
        this._ownerFileCache = null;
        return true;
      }
      if (!st.isFile()) {
        this._ownerFileCache = null;
        return true;
      }
      const sig = `${st.mtimeMs}:${st.size}:${st.ctimeMs}`;
      if (this._ownerFileCache && this._ownerFileCache.path === this.pidFile && this._ownerFileCache.sig === sig) {
        return this._ownerFileCache.owned;
      }
      const cur = JSON.parse(fs.readFileSync(this.pidFile, 'utf8'));
      const owned = !cur || !cur.token || cur.token === this.ownerToken;
      this._ownerFileCache = { path: this.pidFile, sig, owned };
      return owned;
    } catch {
      this._ownerFileCache = null;
      return true;
    }
  }

  releaseOwnership() {
    this._ownerFileCache = null;
    try {
      let st;
      try {
        st = fs.lstatSync(this.pidFile);
      } catch {
        return;
      }
      if (st.isSymbolicLink() || !st.isFile()) return;
      const cur = JSON.parse(fs.readFileSync(this.pidFile, 'utf8'));
      if (cur && cur.token === this.ownerToken) {
        fs.unlinkSync(this.pidFile);
      }
    } catch {}
  }

  start({ claimPid = true, watchFiles = true } = {}) {
    if (this.running) return;
    if (this._standbyTimer) {
      clearInterval(this._standbyTimer);
      this._standbyTimer = null;
    }
    const claimed = claimPid ? this.claimOwnership() : true;
    if (claimed === false) return;
    if (claimed && typeof claimed === 'object' && claimed.standby) {
      this._standbyTimer = setInterval(() => {
        let pidFileMatches = false;
        if (this.pidFile) {
          try {
            const st = fs.lstatSync(this.pidFile);
            if (!st.isSymbolicLink() && st.isFile()) {
              const raw = fs.readFileSync(this.pidFile, 'utf8').trim();
              const meta = raw.startsWith('{') ? JSON.parse(raw) : null;
              pidFileMatches = Number(meta?.pid) === claimed.incumbentPid;
            }
          } catch {}
        }
        if (!pidFileMatches || !isPidAlive(claimed.incumbentPid)) {
          clearInterval(this._standbyTimer);
          this._standbyTimer = null;
          this.start({ claimPid, watchFiles });
        }
      }, 15000);
      return;
    }
    this.running = true;
    const initialPort = discoverActivePort(this.overridePort, this.portFile);
    this.log(`[boot] PrismDaemon started (pid=${process.pid}, activePort=${initialPort || 'none'}, root=${this.rootDir})`);
    this.rebuildBundle();
    if (!this.silent) {
      this._autoUpdater?.start?.();
    }

    if (watchFiles) {
      let pendingCodeChange = false;
      const devWatch = process.env.AG_PRISM_DEV_WATCH === '1';
      const configPath = path.join(this.rootDir, 'config.json');
      const watchTargetDir = devWatch ? this.rootDir : path.dirname(configPath);
      const configBaseName = path.basename(configPath);
      let lastConfigMtimeMs = 0;
      try {
        lastConfigMtimeMs = fs.statSync(configPath).mtimeMs || 0;
      } catch {}
      try {
        this.fsw = fs.watch(watchTargetDir, devWatch ? { recursive: true } : { persistent: false }, (_, filename) => {
          if (!this.running) return;
          const base = filename ? path.basename(String(filename)) : '';
          if (!devWatch) {
            if (base && base.toLowerCase() !== configBaseName.toLowerCase()) return;
            if (!base) {
              let nextMtime = 0;
              try {
                nextMtime = fs.statSync(configPath).mtimeMs || 0;
              } catch {}
              if (nextMtime === lastConfigMtimeMs) return;
              lastConfigMtimeMs = nextMtime;
            } else {
              try {
                lastConfigMtimeMs = fs.statSync(configPath).mtimeMs || 0;
              } catch {}
            }
            if (Date.now() < this._selfConfigWriteUntil) return;
          } else {
            if (!base || base.startsWith('.') || !/\.(css|c?js|mjs|json)$/i.test(base)) return;
            if (base === 'daemon.log' || base === 'watch.log' || base === 'repo-meta.json') return;
            if (base.toLowerCase() === configBaseName.toLowerCase()) {
              if (Date.now() < this._selfConfigWriteUntil) return;
            } else {
              pendingCodeChange = true;
            }
          }
          if (this._reloadTimer) {
            clearTimeout(this._reloadTimer);
            this._reloadTimer = null;
          }
          const delayMs = pendingCodeChange ? 180 : 120;
          this._reloadTimer = setTimeout(async () => {
            this._reloadTimer = null;
            if (!this.running) return;
            const isCodeChange = pendingCodeChange;
            pendingCodeChange = false;
            try {
              if (!isCodeChange) {
                await this.broadcastConfigRefresh();
                return;
              }
              this.rebuildBundle();
              const activeItems = [...this.sessions.values()].filter((e) => e && !e.session.closed);
              await Promise.allSettled(activeItems.map((entry) => this.applyToEntry(entry)));
            } catch {}
          }, delayMs);
          if (this._reloadTimer && typeof this._reloadTimer.unref === 'function') {
            this._reloadTimer.unref();
          }
        });
        if (this.fsw && typeof this.fsw.unref === 'function') this.fsw.unref();
      } catch {}
    }

    this.timer = setInterval(() => {
      void this.tick();
    }, this.pollIntervalMs);
    void this.tick();
  }

  async stop(cleanPageDom = false) {
    this._autoUpdater?.stop?.();
    this._flushUsageDiskCache();
    this.running = false;
    if (this._standbyTimer) {
      clearInterval(this._standbyTimer);
      this._standbyTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this._reloadTimer) {
      clearTimeout(this._reloadTimer);
      this._reloadTimer = null;
    }
    if (this._bundleCacheFlushTimer) {
      clearTimeout(this._bundleCacheFlushTimer);
      this._bundleCacheFlushTimer = null;
    }
    if (this._discoverTimer) {
      clearTimeout(this._discoverTimer);
      this._discoverTimer = null;
    }
    if (this._managedTimers) {
      for (const t of this._managedTimers) {
        clearTimeout(t);
      }
      this._managedTimers.clear();
    }
    if (this.sessions && typeof this.sessions.values === 'function') {
      for (const entry of this.sessions.values()) {
        if (entry && entry._healTimer) {
          clearTimeout(entry._healTimer);
          entry._healTimer = null;
        }
      }
    }
    if (this.fsw) {
      try { this.fsw.close(); } catch {}
      this.fsw = null;
    }
    await this.detachAll(cleanPageDom);
    const standaloneLsClient = this._lazyLsClient && this._lazyLsClient !== this._lazyStore?.client ? this._lazyLsClient : null;
    for (const svc of [this._lazyUsage, this._lazyStore, standaloneLsClient]) {
      if (!svc) continue;
      try {
        if (typeof svc.dispose === 'function') await svc.dispose();
        else if (typeof svc.close === 'function') await svc.close();
        else if (typeof svc.stop === 'function') await svc.stop();
      } catch {}
    }
    this._lazyUsage = null;
    this._lazyStore = null;
    this._lazyLsClient = null;
    this._backendSummariesCache = null;
    this._backendSummariesAt = 0;
    this._localAppConvCache = null;
    this._usageDiskCache = null;
    this.mdReaderExpr = '';
    this.mdReaderHash = '';
    this.chatExecVizExpr = '';
    this.chatExecVizHash = '';
    this.memoryPanelExpr = '';
    this.memoryPanelHash = '';
    this._setOmniExpr('');
    if (this.omniServer) {
      const srv = this.omniServer;
      this.omniServer = null;
      this._omniServerPromise = null;
      await srv.stop().catch(() => {});
    }
    this.releaseOwnership();
  }
}

function parseArgs(argv) {
  const args = argv.slice(2);
  let once = false;
  let forceReplace = false;
  let port = null;
  let rootDir = DEFAULT_ROOT_DIR;
  let gitRepoDir = null;
  let outFile = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--once') once = true;
    else if (a === '--force-replace') forceReplace = true;
    else if (a === '--port' && args[i + 1]) port = parseInt(args[++i], 10);
    else if (a === '--root' && args[i + 1]) rootDir = path.resolve(args[++i]);
    else if (a === '--repo' && args[i + 1]) gitRepoDir = path.resolve(args[++i]);
    else if (a === '--out' && args[i + 1]) outFile = path.resolve(args[++i]);
  }
  return { once, forceReplace, port, rootDir, gitRepoDir, outFile };
}

export function isMainEntry(argv1, moduleFilename = __filename) {
  if (!argv1 || !moduleFilename) return false;
  let selfPath = String(moduleFilename);
  if (selfPath.startsWith('file://')) {
    try {
      selfPath = fileURLToPath(selfPath);
    } catch {
      return false;
    }
  }
  let resolvedArgv;
  let resolvedSelf;
  try {
    resolvedArgv = canonicalRealpathSync(argv1);
  } catch {
    resolvedArgv = path.resolve(argv1);
  }
  try {
    resolvedSelf = canonicalRealpathSync(selfPath);
  } catch {
    resolvedSelf = path.resolve(selfPath);
  }
  if (process.platform === 'win32') {
    return (
      resolvedArgv.replace(/^\\\\\?\\/, '').toLowerCase() ===
      resolvedSelf.replace(/^\\\\\?\\/, '').toLowerCase()
    );
  }
  return resolvedArgv === resolvedSelf;
}

export const DAEMON_SHUTDOWN_SIGNALS = Object.freeze(['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']);

export function registerDaemonShutdownSignals(daemon, opts = {}) {
  const proc = opts.proc || process;
  const exitFn = typeof opts.exit === 'function' ? opts.exit : (code) => proc.exit(code);
  let shuttingDown = false;
  let shutdownPromise = null;
  const shutdown = () => {
    if (shuttingDown) return shutdownPromise;
    shuttingDown = true;
    shutdownPromise = Promise.resolve()
      .then(() => daemon.stop(false))
      .catch(() => {})
      .finally(() => {
        exitFn(0);
      });
    return shutdownPromise;
  };
  const listeners = [];
  for (const sig of DAEMON_SHUTDOWN_SIGNALS) {
    const handler = () => {
      void shutdown();
    };
    proc.on(sig, handler);
    listeners.push({ sig, handler });
  }
  return {
    shutdown,
    dispose() {
      if (typeof proc.off === 'function') {
        for (const { sig, handler } of listeners) {
          proc.off(sig, handler);
        }
      }
    },
  };
}

if (isMainEntry(process.argv[1], __filename)) {
  const cli = parseArgs(process.argv);
  const daemon = new PrismDaemon({
    rootDir: cli.rootDir,
    gitRepoDir: cli.gitRepoDir,
    overridePort: cli.port,
    forceReplace: cli.forceReplace,
  });

  if (cli.once) {
    daemon.running = true;
    daemon.rebuildBundle();
    daemon
      .tick()
      .then(async (res) => {
        if (cli.outFile) {
          fs.writeFileSync(cli.outFile, JSON.stringify({ ok: true, ...res }, null, 2), 'utf8');
        } else {
          console.log(JSON.stringify({ ok: true, ...res }, null, 2));
        }
        await daemon.stop(false);
        process.exit(0);
      })
      .catch(async (err) => {
        console.error('[agy-slate daemon] error:', err.message);
        await daemon.stop(false);
        process.exitCode = 1;
      });
  } else {
    daemon.start({ claimPid: true, watchFiles: true });
    registerDaemonShutdownSignals(daemon);
    process.on('uncaughtException', (err) => {
      daemon.log(`[!] uncaughtException: ${err?.stack || err}`);
    });
    process.on('unhandledRejection', (err) => {
      daemon.log(`[!] unhandledRejection: ${err?.stack || err}`);
    });
  }
}
