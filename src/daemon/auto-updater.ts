import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type { UpdaterApplyResult, UpdaterStatusSnapshot } from '../shared/protocol';
import { redactSecrets } from './memory-client';

export const UPDATE_REPO = 'gulush1/agy-slate';
export const RELEASES_API_URL = 'https://api.github.com/repos/gulush1/agy-slate/releases/latest';
export const ALLOWED_UPDATE_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'codeload.github.com',
]);
export const DEFAULT_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
export const DEFAULT_STARTUP_DELAY_MS = 12_000;
export const MAX_ASSET_BYTES = 16 * 1024 * 1024;
export const MAX_CHECKSUM_BYTES = 64 * 1024;
export const MAX_EXTRACTED_BYTES = 48 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 512;
export const MAX_REDIRECTS = 5;
export const DEFAULT_FETCH_TIMEOUT_MS = 15_000;
export const DEFAULT_ASSET_TIMEOUT_MS = 45_000;
export const STAGE_DIR_PREFIX = 'agy-slate-upd-';
export const REQUIRED_STAGED_FILES = [
  'package.json',
  'plugin.json',
  'dist/runtime.js',
  'dist/agy-slate-daemon.mjs',
  'tools/install-plugin.mjs',
] as const;

const MAX_RELEASE_JSON_BYTES = 256 * 1024;
const DEFAULT_STALE_TEMP_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const RENAME_MAX_ATTEMPTS = 4;
const RENAME_RETRY_DELAY_MS = 15;
const RETRYABLE_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(4));
const SEMVER_RE =
  /^\s*[vV]?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?\s*$/;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
  normalized: string;
}

export interface PersistedUpdaterState {
  latestVersion: string | null;
  releaseUrl: string | null;
  publishedAt: string | null;
  lastCheckedAt: string | null;
  lastAppliedVersion: string | null;
  lastAppliedAt: string | null;
  assetName: string | null;
  assetUrl: string | null;
  checksumUrl: string | null;
  error: string | null;
}

export interface InstallRunnerInfo {
  rootDir: string;
  currentVersion: string;
  targetVersion: string;
  assetName: string;
  releaseUrl: string | null;
}

export type InstallRunner = (stagedRoot: string, info: InstallRunnerInfo) => void | Promise<void>;

export interface CheckForUpdateOptions {
  rootDir: string;
  statePath?: string;
  currentVersion?: string;
  autoUpdate?: boolean;
  apiUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  allowLoopbackForTest?: boolean;
  allowUnsignedForTest?: boolean;
}

export interface ApplyUpdateOptions extends CheckForUpdateOptions {
  installRunner?: InstallRunner;
  assetTimeoutMs?: number;
  tmpRoot?: string;
  log?: (msg: string) => void;
}

export interface AutoUpdaterOptions {
  rootDir: string;
  statePath?: string;
  getAutoUpdateEnabled: () => boolean;
  log?: (msg: string) => void;
  intervalMs?: number;
  startupDelayMs?: number;
  fetchImpl?: typeof fetch;
  installRunner?: InstallRunner;
  allowLoopbackForTest?: boolean;
  allowUnsignedForTest?: boolean;
  apiUrl?: string;
  tmpRoot?: string;
}

export interface AutoUpdater {
  start(): void;
  stop(): void;
  getStatus(): UpdaterStatusSnapshot;
  checkNow(opts?: { force?: boolean }): Promise<UpdaterStatusSnapshot>;
  applyNow(): Promise<UpdaterApplyResult>;
}

let stateWriteSeq = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getErrorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null || !('code' in err)) return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function formatError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return redactSecrets(raw).slice(0, 280);
}

function parseSemver(raw: string): ParsedSemver | null {
  if (typeof raw !== 'string') return null;
  const match = SEMVER_RE.exec(raw);
  if (!match) return null;
  const majorStr = match[1];
  const minorStr = match[2];
  const patchStr = match[3];
  if (!majorStr || !minorStr || !patchStr) return null;
  const major = Number.parseInt(majorStr, 10);
  const minor = Number.parseInt(minorStr, 10);
  const patch = Number.parseInt(patchStr, 10);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) return null;
  const preRaw = match[4] ?? '';
  const prerelease = preRaw ? preRaw.split('.') : [];
  const base = `${major}.${minor}.${patch}`;
  const normalized = prerelease.length > 0 ? `${base}-${prerelease.join('.')}` : base;
  return { major, minor, patch, prerelease, normalized };
}

function safeCompareSemver(a: string, b: string): number | null {
  try {
    return compareSemver(a, b);
  } catch {
    return null;
  }
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) throw new Error(`Invalid semver comparison: "${a}" vs "${b}"`);
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;
  const len = Math.min(aPre.length, bPre.length);
  for (let i = 0; i < len; i += 1) {
    const idA = aPre[i] ?? '';
    const idB = bPre[i] ?? '';
    if (idA === idB) continue;
    const numA = /^\d+$/.test(idA);
    const numB = /^\d+$/.test(idB);
    if (numA && numB) {
      const na = Number.parseInt(idA, 10);
      const nb = Number.parseInt(idB, 10);
      if (na !== nb) return na > nb ? 1 : -1;
      continue;
    }
    if (numA && !numB) return -1;
    if (!numA && numB) return 1;
    return idA > idB ? 1 : -1;
  }
  if (aPre.length === bPre.length) return 0;
  return aPre.length > bPre.length ? 1 : -1;
}

function normalizeChecksumFilename(rawName: string): string {
  let clean = rawName.trim().replaceAll('\\', '/');
  while (clean.startsWith('./')) {
    clean = clean.slice(2);
  }
  return clean;
}

export function parseSha256Sums(rawText: string, assetName: string): string | null {
  if (typeof rawText !== 'string' || typeof assetName !== 'string') return null;
  if (Buffer.byteLength(rawText, 'utf8') > MAX_CHECKSUM_BYTES) return null;
  const target = normalizeChecksumFilename(assetName);
  if (!target) return null;
  const lines = rawText.split(/\r?\n/);
  let found: string | null = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    let hash = '';
    let file = '';
    const gnuMatch = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
    if (gnuMatch) {
      hash = (gnuMatch[1] ?? '').toLowerCase();
      file = normalizeChecksumFilename(gnuMatch[2] ?? '');
    } else {
      const bsdMatch = /^SHA256\s*\((.+)\)\s*=\s*([0-9a-fA-F]{64})$/i.exec(line);
      if (bsdMatch) {
        file = normalizeChecksumFilename(bsdMatch[1] ?? '');
        hash = (bsdMatch[2] ?? '').toLowerCase();
      }
    }
    if (!hash || !/^[0-9a-f]{64}$/.test(hash) || file !== target) continue;
    if (found !== null && found !== hash) return null;
    found = hash;
  }
  return found;
}

export function isAllowedUpdateUrl(rawUrl: string, allowLoopbackForTest = false): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (allowLoopbackForTest && (host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1')) {
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.port !== '' && parsed.port !== '443') return false;
  return ALLOWED_UPDATE_HOSTS.has(host);
}

function computeCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = (CRC32_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function findZipEocdOffset(zipBuf: Buffer): number {
  if (zipBuf.length < 22) return -1;
  const minOffset = Math.max(0, zipBuf.length - 22 - 0xffff);
  for (let i = zipBuf.length - 22; i >= minOffset; i -= 1) {
    if (zipBuf.readUInt32LE(i) !== 0x06054b50) continue;
    const commentLen = zipBuf.readUInt16LE(i + 20);
    if (i + 22 + commentLen === zipBuf.length) return i;
  }
  return -1;
}

interface VerifiedZipEntry {
  targetPath: string;
  isDir: boolean;
  data: Buffer;
}

export function extractZipSafe(zipBuf: Buffer, destDir: string): void {
  if (!Buffer.isBuffer(zipBuf)) throw new Error('Invalid ZIP buffer');
  const resolvedDestRoot = path.resolve(destDir);
  const eocd = findZipEocdOffset(zipBuf);
  if (eocd < 0) throw new Error('Invalid ZIP archive: EOCD not found');

  const diskNo = zipBuf.readUInt16LE(eocd + 4);
  const cdDiskNo = zipBuf.readUInt16LE(eocd + 6);
  const diskEntries = zipBuf.readUInt16LE(eocd + 8);
  const totalEntries = zipBuf.readUInt16LE(eocd + 10);
  const cdSize = zipBuf.readUInt32LE(eocd + 12);
  const cdOffset = zipBuf.readUInt32LE(eocd + 16);

  if (diskNo !== 0 || cdDiskNo !== 0 || diskEntries !== totalEntries) {
    throw new Error('Multi-disk ZIP archives are not supported');
  }
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported');
  }
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP entry count ${totalEntries} exceeds limit ${MAX_ZIP_ENTRIES}`);
  }
  if (cdOffset + cdSize > eocd) {
    throw new Error('Invalid ZIP central directory bounds');
  }

  const verifiedEntries: VerifiedZipEntry[] = [];
  const seenPaths = new Set<string>();
  let cdPos = cdOffset;
  let declaredBytes = 0;
  let actualBytes = 0;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cdPos + 46 > cdOffset + cdSize) throw new Error('Truncated ZIP central directory header');
    if (zipBuf.readUInt32LE(cdPos) !== 0x02014b50) throw new Error('Invalid ZIP central directory signature');

    const flags = zipBuf.readUInt16LE(cdPos + 8);
    if ((flags & 0x01) !== 0) throw new Error('Encrypted ZIP entries are not allowed');
    const method = zipBuf.readUInt16LE(cdPos + 10);
    const expectedCrc = zipBuf.readUInt32LE(cdPos + 16);
    const compSize = zipBuf.readUInt32LE(cdPos + 20);
    const uncompSize = zipBuf.readUInt32LE(cdPos + 24);
    const nameLen = zipBuf.readUInt16LE(cdPos + 28);
    const extraLen = zipBuf.readUInt16LE(cdPos + 30);
    const commentLen = zipBuf.readUInt16LE(cdPos + 32);
    const extAttr = zipBuf.readUInt32LE(cdPos + 38);
    const lfhOffset = zipBuf.readUInt32LE(cdPos + 42);

    if (compSize === 0xffffffff || uncompSize === 0xffffffff || lfhOffset === 0xffffffff) {
      throw new Error('ZIP64 entry fields are not supported');
    }

    const entryEnd = cdPos + 46 + nameLen + extraLen + commentLen;
    if (entryEnd > cdOffset + cdSize) throw new Error('Truncated ZIP central directory entry');

    const unixFileType = (extAttr >>> 16) & 0o170000;
    if (unixFileType === 0o120000) {
      throw new Error('ZIP symlink entry rejected');
    }
    if (unixFileType !== 0 && unixFileType !== 0o100000 && unixFileType !== 0o040000) {
      throw new Error('Unsupported ZIP entry file mode');
    }

    const rawName = zipBuf.subarray(cdPos + 46, cdPos + 46 + nameLen).toString('utf8');
    cdPos = entryEnd;

    if (!rawName || rawName.includes('\0')) throw new Error('Invalid ZIP entry filename');
    if (rawName.startsWith('/') || rawName.startsWith('\\') || /^[A-Za-z]:/.test(rawName)) {
      throw new Error(`Disallowed absolute ZIP path: ${rawName}`);
    }

    const normName = rawName.replaceAll('\\', '/');
    const isDir = normName.endsWith('/') || unixFileType === 0o040000;
    const trimmedName = normName.replace(/\/+$/, '');
    const segments = trimmedName ? trimmedName.split('/') : [];
    if (!isDir && segments.length === 0) throw new Error('Invalid empty ZIP file entry');
    for (const seg of segments) {
      if (!seg || seg === '.' || seg === '..') {
        throw new Error(`ZIP path traversal rejected: ${rawName}`);
      }
    }

    if (segments.length === 0) continue;

    const targetPath = path.resolve(resolvedDestRoot, ...segments);
    const rel = path.relative(resolvedDestRoot, targetPath);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`ZIP path escaped destination: ${rawName}`);
    }

    const dedupKey = rel.replaceAll('\\', '/').toLowerCase();
    if (!isDir) {
      if (seenPaths.has(dedupKey)) throw new Error(`Duplicate ZIP entry rejected: ${rawName}`);
      seenPaths.add(dedupKey);
    }

    declaredBytes += uncompSize;
    if (declaredBytes > MAX_EXTRACTED_BYTES) {
      throw new Error(`ZIP declared uncompressed bytes exceed limit ${MAX_EXTRACTED_BYTES}`);
    }

    if (lfhOffset + 30 > cdOffset) throw new Error('Invalid ZIP local file header offset');
    if (zipBuf.readUInt32LE(lfhOffset) !== 0x04034b50) throw new Error('Invalid ZIP local file header signature');
    const lfhNameLen = zipBuf.readUInt16LE(lfhOffset + 26);
    const lfhExtraLen = zipBuf.readUInt16LE(lfhOffset + 28);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > cdOffset) throw new Error('Invalid ZIP entry data bounds');

    const compSlice = zipBuf.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (isDir) {
      if (compSize !== 0 || uncompSize !== 0) throw new Error(`Non-empty directory entry in ZIP: ${rawName}`);
      data = Buffer.alloc(0);
    } else if (method === 0) {
      if (compSize !== uncompSize) throw new Error(`Stored ZIP size mismatch for ${rawName}`);
      data = Buffer.from(compSlice);
    } else if (method === 8) {
      const remainingBudget = MAX_EXTRACTED_BYTES - actualBytes;
      if (remainingBudget <= 0 && uncompSize > 0) {
        throw new Error(`ZIP extracted bytes exceed limit ${MAX_EXTRACTED_BYTES}`);
      }
      data = zlib.inflateRawSync(compSlice, { maxOutputLength: Math.max(1, remainingBudget) });
      if (data.length !== uncompSize) {
        throw new Error(`Inflated ZIP size mismatch for ${rawName}`);
      }
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${rawName}`);
    }

    actualBytes += data.length;
    if (actualBytes > MAX_EXTRACTED_BYTES) {
      throw new Error(`ZIP extracted bytes exceed limit ${MAX_EXTRACTED_BYTES}`);
    }

    if (!isDir && computeCrc32(data) !== expectedCrc) {
      throw new Error(`ZIP CRC-32 mismatch for ${rawName}`);
    }

    verifiedEntries.push({ targetPath, isDir, data });
  }

  if (cdPos !== cdOffset + cdSize) {
    throw new Error('ZIP central directory length mismatch');
  }

  fs.mkdirSync(resolvedDestRoot, { recursive: true });
  const rootStat = fs.lstatSync(resolvedDestRoot);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error('Refusing symlink extraction root');
  }

  for (const entry of verifiedEntries) {
    if (entry.isDir) {
      fs.mkdirSync(entry.targetPath, { recursive: true });
      const dirSt = fs.lstatSync(entry.targetPath);
      if (dirSt.isSymbolicLink() || !dirSt.isDirectory()) {
        throw new Error('Refusing symlink directory inside extracted archive');
      }
    } else {
      const parent = path.dirname(entry.targetPath);
      fs.mkdirSync(parent, { recursive: true });
      const parentSt = fs.lstatSync(parent);
      if (parentSt.isSymbolicLink() || !parentSt.isDirectory()) {
        throw new Error('Refusing symlink parent directory inside extracted archive');
      }
      fs.writeFileSync(entry.targetPath, entry.data, { flag: 'wx', mode: 0o644 });
    }
  }
}

export function cleanupStaleUpdateTempDirsSync(
  tmpRoot: string = os.tmpdir(),
  maxAgeMs: number = DEFAULT_STALE_TEMP_MAX_AGE_MS,
): void {
  try {
    const resolvedRoot = path.resolve(tmpRoot);
    const now = Date.now();
    const entries = fs.readdirSync(resolvedRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.name.startsWith(STAGE_DIR_PREFIX)) continue;
      const fullPath = path.join(resolvedRoot, entry.name);
      try {
        const st = fs.lstatSync(fullPath);
        if (st.isSymbolicLink() || !st.isDirectory()) continue;
        if (now - st.mtimeMs >= maxAgeMs) {
          fs.rmSync(fullPath, { recursive: true, force: true });
        }
      } catch {
        void 0;
      }
    }
  } catch {
    void 0;
  }
}

function assertNonSymlinkPathInsideRoot(rootDir: string, relFile: string): string {
  const parts = relFile.split('/');
  let current = rootDir;
  for (let i = 0; i < parts.length; i += 1) {
    const seg = parts[i];
    if (!seg) throw new Error(`Invalid staged path: ${relFile}`);
    current = path.join(current, seg);
    const st = fs.lstatSync(current);
    if (st.isSymbolicLink()) {
      throw new Error(`Symlink rejected in staged release: ${relFile}`);
    }
    if (i < parts.length - 1) {
      if (!st.isDirectory()) throw new Error(`Expected directory for ${relFile}`);
    } else if (!st.isFile() || st.size <= 0) {
      throw new Error(`Missing or empty required staged file: ${relFile}`);
    }
  }
  return current;
}

export function resolveAndVerifyStagedRootSync(extractDir: string, expectedVersion: string): string {
  const expectedParsed = parseSemver(expectedVersion);
  if (!expectedParsed) throw new Error(`Invalid expected release version: ${expectedVersion}`);
  const baseRoot = path.resolve(extractDir);
  const baseStat = fs.lstatSync(baseRoot);
  if (baseStat.isSymbolicLink() || !baseStat.isDirectory()) {
    throw new Error('Staged extraction directory must be a non-symlink directory');
  }

  let stagedRoot = baseRoot;
  const directPkgPath = path.join(baseRoot, 'package.json');
  let hasDirectPkg = false;
  try {
    const st = fs.lstatSync(directPkgPath);
    hasDirectPkg = !st.isSymbolicLink() && st.isFile();
  } catch {
    hasDirectPkg = false;
  }

  if (!hasDirectPkg) {
    const topEntries = fs.readdirSync(baseRoot, { withFileTypes: true });
    if (topEntries.length !== 1) {
      throw new Error('Staged archive missing package.json at root');
    }
    const only = topEntries[0]!;
    const candidate = path.join(baseRoot, only.name);
    const candidateStat = fs.lstatSync(candidate);
    if (candidateStat.isSymbolicLink() || !candidateStat.isDirectory()) {
      throw new Error('Staged wrapper entry must be a regular directory');
    }
    stagedRoot = candidate;
  }

  for (const reqFile of REQUIRED_STAGED_FILES) {
    assertNonSymlinkPathInsideRoot(stagedRoot, reqFile);
  }

  const pkgRaw = JSON.parse(fs.readFileSync(path.join(stagedRoot, 'package.json'), 'utf8')) as unknown;
  if (!isRecord(pkgRaw) || typeof pkgRaw.version !== 'string') {
    throw new Error('Staged package.json missing version string');
  }
  const pkgVer = parseSemver(pkgRaw.version);
  if (!pkgVer || pkgVer.normalized !== expectedParsed.normalized) {
    throw new Error(`Staged package.json version "${pkgRaw.version}" does not match expected "${expectedParsed.normalized}"`);
  }

  const pluginRaw = JSON.parse(fs.readFileSync(path.join(stagedRoot, 'plugin.json'), 'utf8')) as unknown;
  if (!isRecord(pluginRaw)) {
    throw new Error('Staged plugin.json is invalid');
  }
  if (typeof pluginRaw.version === 'string' && pluginRaw.version.trim()) {
    const pluginVer = parseSemver(pluginRaw.version);
    if (!pluginVer || pluginVer.normalized !== expectedParsed.normalized) {
      throw new Error(`Staged plugin.json version "${pluginRaw.version}" does not match expected "${expectedParsed.normalized}"`);
    }
  }

  return stagedRoot;
}

function readVersionFromJsonFile(filePath: string): string | null {
  try {
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > 256 * 1024) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
    if (!isRecord(parsed) || typeof parsed.version !== 'string') return null;
    const sem = parseSemver(parsed.version);
    return sem ? sem.normalized : null;
  } catch {
    return null;
  }
}

export function readCurrentVersionSync(rootDir: string): string {
  const candidates = [
    path.join(rootDir, 'package.json'),
    path.join(rootDir, 'plugin.json'),
    path.join(rootDir, 'dist', 'build-meta.json'),
  ];
  for (const candidate of candidates) {
    const ver = readVersionFromJsonFile(candidate);
    if (ver) return ver;
  }
  if (typeof __SLATE_V2_VERSION__ === 'string') {
    const fallback = parseSemver(__SLATE_V2_VERSION__);
    if (fallback) return fallback.normalized;
  }
  return '2.0.0';
}

function emptyPersistedState(): PersistedUpdaterState {
  return {
    latestVersion: null,
    releaseUrl: null,
    publishedAt: null,
    lastCheckedAt: null,
    lastAppliedVersion: null,
    lastAppliedAt: null,
    assetName: null,
    assetUrl: null,
    checksumUrl: null,
    error: null,
  };
}

function sanitizeNullableString(val: unknown, maxLen = 512): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed && trimmed.length <= maxLen ? trimmed : null;
}

function resolveStatePath(rootDir: string, customPath?: string): string {
  return customPath ? path.resolve(customPath) : path.join(path.resolve(rootDir), 'telemetry', 'updater-state.json');
}

function assertSafeStateTarget(statePath: string, createDir: boolean): void {
  const dir = path.dirname(statePath);
  if (createDir) {
    fs.mkdirSync(dir, { recursive: true });
  }
  try {
    const dirStat = fs.lstatSync(dir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
      throw new Error('Refusing symlink updater state directory');
    }
  } catch (err) {
    if (getErrorCode(err) === 'ENOENT' && !createDir) return;
    throw err;
  }
  try {
    const st = fs.lstatSync(statePath);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error('Refusing symlink or non-regular updater state file');
    }
  } catch (err) {
    if (getErrorCode(err) === 'ENOENT') return;
    throw err;
  }
}

function readPersistedState(statePath: string): PersistedUpdaterState {
  assertSafeStateTarget(statePath, false);
  let rawText: string;
  try {
    rawText = fs.readFileSync(statePath, 'utf8');
  } catch (err) {
    if (getErrorCode(err) === 'ENOENT') return emptyPersistedState();
    throw err;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText) as unknown;
  } catch {
    return emptyPersistedState();
  }
  if (!isRecord(parsed)) return emptyPersistedState();
  const latestRaw = sanitizeNullableString(parsed.latestVersion, 64);
  const appliedRaw = sanitizeNullableString(parsed.lastAppliedVersion, 64);
  return {
    latestVersion: latestRaw ? (parseSemver(latestRaw)?.normalized ?? null) : null,
    releaseUrl: sanitizeNullableString(parsed.releaseUrl, 1024),
    publishedAt: sanitizeNullableString(parsed.publishedAt, 64),
    lastCheckedAt: sanitizeNullableString(parsed.lastCheckedAt, 64),
    lastAppliedVersion: appliedRaw ? (parseSemver(appliedRaw)?.normalized ?? null) : null,
    lastAppliedAt: sanitizeNullableString(parsed.lastAppliedAt, 64),
    assetName: sanitizeNullableString(parsed.assetName, 128),
    assetUrl: sanitizeNullableString(parsed.assetUrl, 1024),
    checksumUrl: sanitizeNullableString(parsed.checksumUrl, 1024),
    error: sanitizeNullableString(parsed.error, 280),
  };
}

function readPersistedStateSafe(statePath: string): PersistedUpdaterState {
  try {
    return readPersistedState(statePath);
  } catch (err) {
    const base = emptyPersistedState();
    base.error = formatError(err);
    return base;
  }
}

function writePersistedStateAtomic(statePath: string, next: PersistedUpdaterState): void {
  assertSafeStateTarget(statePath, true);
  stateWriteSeq += 1;
  const tmpPath = `${statePath}.${process.pid}.${Date.now()}.${stateWriteSeq}.tmp`;
  const payload = `${JSON.stringify(next, null, 2)}\n`;
  const fd = fs.openSync(tmpPath, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, payload, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
  let renamed = false;
  try {
    for (let attempt = 0; attempt < RENAME_MAX_ATTEMPTS; attempt += 1) {
      assertSafeStateTarget(statePath, false);
      try {
        fs.renameSync(tmpPath, statePath);
        renamed = true;
        return;
      } catch (err) {
        const code = getErrorCode(err);
        if (!code || !RETRYABLE_FS_CODES.has(code)) throw err;
        if (attempt < RENAME_MAX_ATTEMPTS - 1) {
          Atomics.wait(SLEEP_BUFFER, 0, 0, RENAME_RETRY_DELAY_MS);
          continue;
        }
        assertSafeStateTarget(statePath, false);
        fs.writeFileSync(statePath, payload, 'utf8');
        return;
      }
    }
  } finally {
    if (!renamed) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        void 0;
      }
    }
  }
}

function readHeader(headers: unknown, name: string): string | null {
  if (!headers || typeof headers !== 'object') return null;
  const maybeGet = (headers as { get?: unknown }).get;
  if (typeof maybeGet === 'function') {
    const val = (maybeGet as (k: string) => unknown).call(headers, name);
    return typeof val === 'string' ? val : null;
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (k.toLowerCase() === lower && typeof v === 'string') return v;
  }
  return null;
}

async function fetchBufferSafe(
  initialUrl: string,
  opts: {
    fetchImpl: typeof fetch;
    maxBytes: number;
    timeoutMs: number;
    accept: string;
    allowLoopbackForTest: boolean;
  },
): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  timer.unref?.();

  try {
    let currentUrl = initialUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (!isAllowedUpdateUrl(currentUrl, opts.allowLoopbackForTest)) {
        throw new Error(`Disallowed update URL: ${currentUrl}`);
      }
      const res = await opts.fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: opts.accept,
          'User-Agent': 'agy-slate-auto-updater',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => void 0);
        if (hop >= MAX_REDIRECTS) {
          throw new Error('Update fetch exceeded maximum redirects');
        }
        const location = readHeader(res.headers, 'location');
        if (!location) {
          throw new Error(`Redirect HTTP ${res.status} missing Location header`);
        }
        currentUrl = new URL(location, currentUrl).toString();
        if (!isAllowedUpdateUrl(currentUrl, opts.allowLoopbackForTest)) {
          throw new Error(`Disallowed redirect URL: ${currentUrl}`);
        }
        continue;
      }

      if (!res.ok || res.status < 200 || res.status >= 300) {
        await res.body?.cancel().catch(() => void 0);
        throw new Error(`Update HTTP ${res.status}`);
      }

      const contentLenRaw = readHeader(res.headers, 'content-length');
      if (contentLenRaw) {
        const declaredLen = Number.parseInt(contentLenRaw, 10);
        if (Number.isFinite(declaredLen) && declaredLen > opts.maxBytes) {
          await res.body?.cancel().catch(() => void 0);
          throw new Error(`Update payload size ${declaredLen} exceeds limit ${opts.maxBytes}`);
        }
      }

      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks: Buffer[] = [];
        let total = 0;
        while (true) {
          const step = await reader.read();
          if (step.done) break;
          if (step.value) {
            const chunk = Buffer.from(step.value.buffer, step.value.byteOffset, step.value.byteLength);
            total += chunk.length;
            if (total > opts.maxBytes) {
              await reader.cancel().catch(() => void 0);
              throw new Error(`Update download exceeded limit of ${opts.maxBytes} bytes`);
            }
            chunks.push(chunk);
          }
        }
        return Buffer.concat(chunks, total);
      }

      if (typeof res.arrayBuffer === 'function') {
        const ab = await res.arrayBuffer();
        if (ab.byteLength > opts.maxBytes) {
          throw new Error(`Update download exceeded limit of ${opts.maxBytes} bytes`);
        }
        return Buffer.from(ab);
      }

      const txt = await res.text();
      const buf = Buffer.from(txt, 'utf8');
      if (buf.length > opts.maxBytes) {
        throw new Error(`Update download exceeded limit of ${opts.maxBytes} bytes`);
      }
      return buf;
    }
    throw new Error('Update fetch exceeded maximum redirects');
  } finally {
    clearTimeout(timer);
  }
}

function buildStatusFromState(
  currentVersion: string,
  state: PersistedUpdaterState,
  autoUpdate: boolean,
  checking: boolean,
  applying: boolean,
): UpdaterStatusSnapshot {
  const cmp = state.latestVersion ? safeCompareSemver(state.latestVersion, currentVersion) : null;
  const updateAvailable = Boolean(state.latestVersion && cmp !== null && cmp > 0 && state.assetUrl);
  return {
    ok: state.error === null,
    repo: UPDATE_REPO,
    currentVersion,
    latestVersion: state.latestVersion,
    updateAvailable,
    autoUpdate,
    checking,
    applying,
    releaseUrl: state.releaseUrl,
    publishedAt: state.publishedAt,
    lastCheckedAt: state.lastCheckedAt,
    lastAppliedVersion: state.lastAppliedVersion,
    error: state.error,
  };
}

export async function checkForUpdate(opts: CheckForUpdateOptions): Promise<UpdaterStatusSnapshot> {
  const rootDir = path.resolve(opts.rootDir);
  const statePath = resolveStatePath(rootDir, opts.statePath);
  const currentVersion = parseSemver(opts.currentVersion ?? readCurrentVersionSync(rootDir))?.normalized ?? '2.0.0';
  const autoUpdate = opts.autoUpdate ?? true;
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const allowLoopback = Boolean(opts.allowLoopbackForTest);
  const allowUnsigned = Boolean(opts.allowUnsignedForTest);
  const apiUrl = opts.apiUrl ?? RELEASES_API_URL;
  const nowIso = new Date().toISOString();

  let prevState = emptyPersistedState();
  try {
    prevState = readPersistedState(statePath);
  } catch (err) {
    const cleanErr = formatError(err);
    return {
      ok: false,
      repo: UPDATE_REPO,
      currentVersion,
      latestVersion: null,
      updateAvailable: false,
      autoUpdate,
      checking: false,
      applying: false,
      releaseUrl: null,
      publishedAt: null,
      lastCheckedAt: nowIso,
      lastAppliedVersion: null,
      error: cleanErr,
    };
  }

  try {
    if (typeof fetchImpl !== 'function') {
      throw new Error('Fetch implementation unavailable');
    }
    const rawBuf = await fetchBufferSafe(apiUrl, {
      fetchImpl,
      maxBytes: MAX_RELEASE_JSON_BYTES,
      timeoutMs: opts.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
      accept: 'application/vnd.github+json',
      allowLoopbackForTest: allowLoopback,
    });
    const release = JSON.parse(rawBuf.toString('utf8')) as unknown;
    if (!isRecord(release)) {
      throw new Error('Invalid GitHub release JSON response');
    }
    if (release.draft === true || release.prerelease === true) {
      throw new Error('Latest GitHub release is marked draft or prerelease');
    }
    const tagRaw = typeof release.tag_name === 'string' ? release.tag_name.trim() : '';
    const parsedTag = parseSemver(tagRaw);
    if (!parsedTag) {
      throw new Error(`Invalid release tag "${tagRaw}"`);
    }
    const latestVersion = parsedTag.normalized;
    const expectedAssetName = `agy-slate-v${latestVersion}.zip`;
    const rawReleaseUrl = typeof release.html_url === 'string' ? release.html_url.trim() : '';
    const releaseUrl = rawReleaseUrl && isAllowedUpdateUrl(rawReleaseUrl, allowLoopback) ? rawReleaseUrl : null;
    const publishedAt =
      typeof release.published_at === 'string' && release.published_at.trim() ? release.published_at.trim() : null;

    const assets = Array.isArray(release.assets) ? release.assets : [];
    let zipUrl: string | null = null;
    let checksumUrl: string | null = null;

    for (const item of assets) {
      if (!isRecord(item)) continue;
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      const dlUrl = typeof item.browser_download_url === 'string' ? item.browser_download_url.trim() : '';
      const size = typeof item.size === 'number' ? item.size : null;
      if (!name || !dlUrl || !isAllowedUpdateUrl(dlUrl, allowLoopback)) continue;
      if (name === expectedAssetName) {
        if (size !== null && (size <= 0 || size > MAX_ASSET_BYTES)) {
          throw new Error(`Release asset ${expectedAssetName} has invalid size ${size}`);
        }
        zipUrl = dlUrl;
      } else if (name === 'SHA256SUMS.txt') {
        if (size !== null && (size <= 0 || size > MAX_CHECKSUM_BYTES)) {
          throw new Error(`Release SHA256SUMS.txt has invalid size ${size}`);
        }
        checksumUrl = dlUrl;
      }
    }

    if (!zipUrl) {
      throw new Error(`Release v${latestVersion} missing required asset ${expectedAssetName}`);
    }
    if (!checksumUrl && !allowUnsigned) {
      throw new Error(`Release v${latestVersion} missing required asset SHA256SUMS.txt`);
    }

    const nextState: PersistedUpdaterState = {
      latestVersion,
      releaseUrl,
      publishedAt,
      lastCheckedAt: nowIso,
      lastAppliedVersion: prevState.lastAppliedVersion,
      lastAppliedAt: prevState.lastAppliedAt,
      assetName: expectedAssetName,
      assetUrl: zipUrl,
      checksumUrl,
      error: null,
    };
    writePersistedStateAtomic(statePath, nextState);
    return buildStatusFromState(currentVersion, nextState, autoUpdate, false, false);
  } catch (err) {
    const cleanErr = formatError(err);
    const errState: PersistedUpdaterState = {
      ...prevState,
      lastCheckedAt: nowIso,
      error: cleanErr,
    };
    try {
      writePersistedStateAtomic(statePath, errState);
    } catch {
      void 0;
    }
    return {
      ...buildStatusFromState(currentVersion, errState, autoUpdate, false, false),
      ok: false,
      error: cleanErr,
    };
  }
}

export async function applyUpdate(opts: ApplyUpdateOptions): Promise<UpdaterApplyResult> {
  const rootDir = path.resolve(opts.rootDir);
  const statePath = resolveStatePath(rootDir, opts.statePath);
  const currentVersion = parseSemver(opts.currentVersion ?? readCurrentVersionSync(rootDir))?.normalized ?? '2.0.0';
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const allowLoopback = Boolean(opts.allowLoopbackForTest);
  const allowUnsigned = Boolean(opts.allowUnsignedForTest);
  const tmpRoot = opts.tmpRoot ?? os.tmpdir();

  cleanupStaleUpdateTempDirsSync(tmpRoot);

  let state: PersistedUpdaterState;
  try {
    state = readPersistedState(statePath);
  } catch (err) {
    return {
      ok: false,
      applying: false,
      currentVersion,
      error: formatError(err),
    };
  }

  const cachedReady =
    state.error === null &&
    Boolean(state.latestVersion) &&
    Boolean(state.assetName) &&
    Boolean(state.assetUrl) &&
    (Boolean(state.checksumUrl) || allowUnsigned) &&
    (safeCompareSemver(state.latestVersion ?? '', currentVersion) ?? 0) > 0;

  if (!cachedReady) {
    const checked = await checkForUpdate(opts);
    if (!checked.ok) {
      return {
        ok: false,
        applying: false,
        currentVersion,
        latestVersion: checked.latestVersion ?? undefined,
        releaseUrl: checked.releaseUrl,
        error: checked.error ?? 'Update check failed',
      };
    }
    try {
      state = readPersistedState(statePath);
    } catch (err) {
      return {
        ok: false,
        applying: false,
        currentVersion,
        error: formatError(err),
      };
    }
  }

  const targetVersion = state.latestVersion;
  const assetName = state.assetName;
  const assetUrl = state.assetUrl;
  const checksumUrl = state.checksumUrl;
  const releaseUrl = state.releaseUrl;

  if (!targetVersion || !assetName || !assetUrl || (safeCompareSemver(targetVersion, currentVersion) ?? 0) <= 0) {
    return {
      ok: false,
      applying: false,
      currentVersion,
      latestVersion: targetVersion ?? undefined,
      releaseUrl,
      error: 'No newer update available',
    };
  }

  let stageBase: string | null = null;
  let keepStageDir = false;
  const prevAppliedVersion = state.lastAppliedVersion;
  const prevAppliedAt = state.lastAppliedAt;

  try {
    if (typeof fetchImpl !== 'function') {
      throw new Error('Fetch implementation unavailable');
    }
    if (!isAllowedUpdateUrl(assetUrl, allowLoopback)) {
      throw new Error('Disallowed release asset URL');
    }
    if (!checksumUrl && !allowUnsigned) {
      throw new Error('Missing SHA256SUMS.txt URL for release');
    }

    let expectedHash: string | null = null;
    if (checksumUrl) {
      if (!isAllowedUpdateUrl(checksumUrl, allowLoopback)) {
        throw new Error('Disallowed release checksum URL');
      }
      const checksumBuf = await fetchBufferSafe(checksumUrl, {
        fetchImpl,
        maxBytes: MAX_CHECKSUM_BYTES,
        timeoutMs: opts.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
        accept: 'text/plain, application/octet-stream',
        allowLoopbackForTest: allowLoopback,
      });
      expectedHash = parseSha256Sums(checksumBuf.toString('utf8'), assetName);
      if (!expectedHash) {
        throw new Error(`SHA256SUMS.txt missing valid digest for ${assetName}`);
      }
    }

    const zipBuf = await fetchBufferSafe(assetUrl, {
      fetchImpl,
      maxBytes: MAX_ASSET_BYTES,
      timeoutMs: opts.assetTimeoutMs ?? DEFAULT_ASSET_TIMEOUT_MS,
      accept: 'application/octet-stream',
      allowLoopbackForTest: allowLoopback,
    });

    if (!allowUnsigned || expectedHash !== null) {
      if (!expectedHash) {
        throw new Error('Unsigned release archive rejected');
      }
      const actualHex = crypto.createHash('sha256').update(zipBuf).digest('hex');
      const expectedDigest = Buffer.from(expectedHash, 'hex');
      const actualDigest = Buffer.from(actualHex, 'hex');
      if (
        expectedDigest.length !== 32 ||
        actualDigest.length !== 32 ||
        !crypto.timingSafeEqual(actualDigest, expectedDigest)
      ) {
        throw new Error(`SHA-256 verification failed for ${assetName}`);
      }
    }

    fs.mkdirSync(tmpRoot, { recursive: true });
    stageBase = fs.mkdtempSync(path.join(tmpRoot, STAGE_DIR_PREFIX));
    const extractDir = path.join(stageBase, 'extracted');
    extractZipSafe(zipBuf, extractDir);
    const stagedRoot = resolveAndVerifyStagedRootSync(extractDir, targetVersion);

    const appliedState: PersistedUpdaterState = {
      ...state,
      lastAppliedVersion: targetVersion,
      lastAppliedAt: new Date().toISOString(),
      error: null,
    };

    if (opts.installRunner) {
      await opts.installRunner(stagedRoot, {
        rootDir,
        currentVersion,
        targetVersion,
        assetName,
        releaseUrl,
      });
      writePersistedStateAtomic(statePath, appliedState);
    } else {
      const installerScript = path.join(stagedRoot, 'tools', 'install-plugin.mjs');
      const child = spawn(process.execPath, [installerScript, '--install', '--target', rootDir], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        shell: false,
      });
      await new Promise<void>((resolve, reject) => {
        child.once('spawn', () => {
          child.on('error', () => void 0);
          resolve();
        });
        child.once('error', reject);
      });
      child.unref();
      keepStageDir = true;
      writePersistedStateAtomic(statePath, appliedState);
    }

    opts.log?.(`[agy-slate] applying update v${targetVersion} (from v${currentVersion})`);
    return {
      ok: true,
      applying: true,
      currentVersion,
      latestVersion: targetVersion,
      releaseUrl,
    };
  } catch (err) {
    const cleanErr = formatError(err);
    const errState: PersistedUpdaterState = {
      ...state,
      lastAppliedVersion: prevAppliedVersion,
      lastAppliedAt: prevAppliedAt,
      error: cleanErr,
    };
    try {
      writePersistedStateAtomic(statePath, errState);
    } catch {
      void 0;
    }
    return {
      ok: false,
      applying: false,
      currentVersion,
      latestVersion: targetVersion,
      releaseUrl,
      error: cleanErr,
    };
  } finally {
    if (stageBase && !keepStageDir) {
      try {
        fs.rmSync(stageBase, { recursive: true, force: true });
      } catch {
        void 0;
      }
    }
  }
}

export function createAutoUpdater(options: AutoUpdaterOptions): AutoUpdater {
  const rootDir = path.resolve(options.rootDir);
  const statePath = resolveStatePath(rootDir, options.statePath);
  const intervalMs = Math.max(10_000, options.intervalMs ?? DEFAULT_CHECK_INTERVAL_MS);
  const startupDelayMs = Math.max(0, options.startupDelayMs ?? DEFAULT_STARTUP_DELAY_MS);
  const tmpRoot = options.tmpRoot ?? os.tmpdir();

  let started = false;
  let startupTimer: ReturnType<typeof setTimeout> | null = null;
  let intervalTimer: ReturnType<typeof setInterval> | null = null;
  let checkingPromise: Promise<UpdaterStatusSnapshot> | null = null;
  let applyingPromise: Promise<UpdaterApplyResult> | null = null;

  const getStatus = (): UpdaterStatusSnapshot => {
    const currentVersion = readCurrentVersionSync(rootDir);
    const state = readPersistedStateSafe(statePath);
    return buildStatusFromState(
      currentVersion,
      state,
      Boolean(options.getAutoUpdateEnabled()),
      checkingPromise !== null,
      applyingPromise !== null,
    );
  };

  const checkNow = (opts?: { force?: boolean }): Promise<UpdaterStatusSnapshot> => {
    if (checkingPromise) return checkingPromise;
    if (applyingPromise) return Promise.resolve(getStatus());
    if (opts?.force === false) {
      const existing = readPersistedStateSafe(statePath);
      if (existing.lastCheckedAt && existing.error === null) {
        const elapsed = Date.now() - Date.parse(existing.lastCheckedAt);
        if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < intervalMs * 0.9) {
          return Promise.resolve(getStatus());
        }
      }
    }
    const task = checkForUpdate({
      rootDir,
      statePath,
      autoUpdate: Boolean(options.getAutoUpdateEnabled()),
      apiUrl: options.apiUrl,
      fetchImpl: options.fetchImpl,
      allowLoopbackForTest: options.allowLoopbackForTest,
      allowUnsignedForTest: options.allowUnsignedForTest,
    }).finally(() => {
      checkingPromise = null;
    });
    checkingPromise = task;
    return task;
  };

  const applyNow = (): Promise<UpdaterApplyResult> => {
    if (applyingPromise) return applyingPromise;
    const run = async (): Promise<UpdaterApplyResult> => {
      if (checkingPromise) {
        await checkingPromise.catch(() => void 0);
      }
      return applyUpdate({
        rootDir,
        statePath,
        autoUpdate: Boolean(options.getAutoUpdateEnabled()),
        apiUrl: options.apiUrl,
        fetchImpl: options.fetchImpl,
        installRunner: options.installRunner,
        allowLoopbackForTest: options.allowLoopbackForTest,
        allowUnsignedForTest: options.allowUnsignedForTest,
        tmpRoot,
        log: options.log,
      });
    };
    const task = run().finally(() => {
      applyingPromise = null;
    });
    applyingPromise = task;
    return task;
  };

  const runScheduledCycle = async (): Promise<void> => {
    if (!started || !options.getAutoUpdateEnabled()) return;
    const status = await checkNow({ force: false });
    if (!started || !options.getAutoUpdateEnabled()) return;
    if (status.ok && status.updateAvailable && status.latestVersion && status.latestVersion !== status.lastAppliedVersion) {
      await applyNow();
    }
  };

  const start = (): void => {
    if (started) return;
    started = true;
    cleanupStaleUpdateTempDirsSync(tmpRoot);
    startupTimer = setTimeout(() => {
      startupTimer = null;
      void runScheduledCycle();
    }, startupDelayMs);
    startupTimer.unref?.();
    intervalTimer = setInterval(() => {
      void runScheduledCycle();
    }, intervalMs);
    intervalTimer.unref?.();
  };

  const stop = (): void => {
    if (!started) return;
    started = false;
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
    if (intervalTimer) {
      clearInterval(intervalTimer);
      intervalTimer = null;
    }
  };

  return { start, stop, getStatus, checkNow, applyNow };
}
