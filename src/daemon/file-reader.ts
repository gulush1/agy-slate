import fs from 'node:fs';
import path from 'node:path';
import type { FileReadPayload, FileReadResult } from '../shared/protocol';

const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

const UNC_OR_DOUBLE_SLASH_RE = /^(?:\\\\|\/\/)/;
const WIN_DEVICE_PATH_RE = /^\\\\[.?]\\/;
const NT_DEVICE_PATH_RE = /^\\\?\?\\/;
const WIN_DRIVE_ABS_RE = /^[a-zA-Z]:[\\/]/;
const CONTROL_CHAR_RE = /[\x00-\x1f]/;
const PERCENT_NULL_RE = /%00/i;
const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const WIN_RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

const SENSITIVE_DIRS = new Set([
  '.ssh',
  '.aws',
  '.gnupg',
  '.docker',
  'gh',
  '.azure',
  'gcloud',
]);
const SENSITIVE_EXACT_BASENAMES = new Set([
  '.env',
  'api.json',
  'devtoolsactiveport',
  '.npmrc',
  '.netrc',
  '_netrc',
  'cookies',
  'cookies-journal',
  'login data',
  'login data-journal',
  'login data for account',
  'local state',
  'mcp_config.json',
  'claude_desktop_config.json',
  'hosts.yml',
  'hosts.yaml',
]);

const TEXT_MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.yml': 'text/yaml',
  '.yaml': 'text/yaml',
  '.toml': 'application/toml',
  '.ts': 'text/typescript',
  '.tsx': 'text/tsx',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.cjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.xml': 'application/xml',
  '.svg': 'image/svg+xml',
  '.log': 'text/plain',
  '.diff': 'text/x-diff',
  '.patch': 'text/x-patch',
  '.sql': 'application/sql',
  '.py': 'text/x-python',
  '.java': 'text/x-java-source',
  '.rs': 'text/x-rust',
  '.go': 'text/x-go',
  '.sh': 'text/x-shellscript',
  '.ps1': 'text/x-powershell',
};

const IMAGE_MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

export type SafeFileReadOutcome =
  | { ok: true; data: FileReadResult }
  | { ok: false; error: string; status: number };

function isForbiddenDeviceOrUnc(rawPath: string): boolean {
  return (
    WIN_DEVICE_PATH_RE.test(rawPath) ||
    NT_DEVICE_PATH_RE.test(rawPath) ||
    UNC_OR_DOUBLE_SLASH_RE.test(rawPath)
  );
}

function normalizeCandidatePath(rawInput: string): { ok: true; normalized: string } | { ok: false; status: number; error: string } {
  if (rawInput.includes('\0') || PERCENT_NULL_RE.test(rawInput) || CONTROL_CHAR_RE.test(rawInput)) {
    return { ok: false, status: 400, error: 'Invalid characters in file path' };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) return { ok: false, status: 400, error: 'Empty file path' };
  if (isForbiddenDeviceOrUnc(trimmed)) {
    return { ok: false, status: 403, error: 'UNC and device paths are forbidden' };
  }

  let candidate = trimmed;
  if (/^file:/i.test(trimmed)) {
    if (!/^file:\/\//i.test(trimmed)) {
      return { ok: false, status: 400, error: 'Malformed file URI' };
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { ok: false, status: 400, error: 'Malformed file URI' };
    }
    if (parsed.protocol !== 'file:' || parsed.username !== '' || parsed.password !== '') {
      return { ok: false, status: 400, error: 'Invalid file URI authority' };
    }
    if (parsed.hostname !== '') {
      return { ok: false, status: 403, error: 'Remote file URI hosts and UNC paths are forbidden' };
    }
    if (PERCENT_NULL_RE.test(parsed.pathname) || parsed.pathname.startsWith('//')) {
      return { ok: false, status: 403, error: 'UNC and malformed paths are forbidden' };
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(parsed.pathname);
    } catch {
      return { ok: false, status: 400, error: 'Malformed URI encoding in file path' };
    }
    if (decoded.includes('\0') || CONTROL_CHAR_RE.test(decoded)) {
      return { ok: false, status: 400, error: 'Invalid characters in decoded file path' };
    }
    if (/^\/[a-zA-Z]:[\\/]/.test(decoded)) {
      decoded = decoded.slice(1);
    }
    if (isForbiddenDeviceOrUnc(decoded)) {
      return { ok: false, status: 403, error: 'UNC and device paths are forbidden' };
    }
    candidate = decoded;
  } else if (/^\/[a-zA-Z]:[\\/]/.test(trimmed)) {
    candidate = trimmed.slice(1);
  } else if (!WIN_DRIVE_ABS_RE.test(trimmed) && URL_SCHEME_RE.test(trimmed)) {
    return { ok: false, status: 400, error: 'Unsupported URI scheme' };
  }

  const isWinDrive = WIN_DRIVE_ABS_RE.test(candidate);
  if (process.platform === 'win32') {
    if (!isWinDrive) {
      return { ok: false, status: 400, error: 'File path must be a local absolute drive path' };
    }
    if (candidate.indexOf(':', 2) !== -1) {
      return { ok: false, status: 403, error: 'Alternate data streams are forbidden' };
    }
  } else if (!path.isAbsolute(candidate) && !isWinDrive) {
    return { ok: false, status: 400, error: 'File path must be absolute' };
  }

  const normalized = path.normalize(candidate);
  if (isForbiddenDeviceOrUnc(normalized)) {
    return { ok: false, status: 403, error: 'UNC and device paths are forbidden' };
  }
  if (process.platform === 'win32' && (!WIN_DRIVE_ABS_RE.test(normalized) || normalized.indexOf(':', 2) !== -1)) {
    return { ok: false, status: 400, error: 'Invalid normalized local path' };
  }
  if (!process.platform.startsWith('win') && !path.isAbsolute(normalized) && !WIN_DRIVE_ABS_RE.test(normalized)) {
    return { ok: false, status: 400, error: 'File path must be absolute' };
  }

  const rawBase = path.basename(normalized).replace(/[. ]+$/, '');
  if (!rawBase || WIN_RESERVED_DEVICE_RE.test(rawBase)) {
    return { ok: false, status: 403, error: 'Reserved device filenames are forbidden' };
  }

  return { ok: true, normalized };
}

export function isSensitiveFilePath(targetPath: string): boolean {
  const slashNorm = targetPath.replaceAll('\\', '/');
  const lower = slashNorm.toLowerCase();
  const segments = lower.split('/').filter(Boolean);
  if (segments.length === 0) return true;

  for (const seg of segments) {
    const cleanSeg = seg.replace(/[. ]+$/, '');
    if (SENSITIVE_DIRS.has(cleanSeg)) return true;
  }

  const rawBase = segments[segments.length - 1] ?? '';
  const base = rawBase.replace(/[. ]+$/, '');
  if (!base) return true;

  if (SENSITIVE_EXACT_BASENAMES.has(base) || SENSITIVE_EXACT_BASENAMES.has(rawBase)) return true;
  if (base.startsWith('.env.') || rawBase.startsWith('.env.')) return true;
  if (base.includes('credentials')) return true;
  if (base.includes('secret')) return true;
  if (base.includes('token')) return true;
  if (base.startsWith('id_rsa') || base.startsWith('id_ed25519') || base.startsWith('id_ecdsa') || base.startsWith('id_dsa')) {
    return true;
  }
  if (base === 'config.json' && /(?:^|\/)plugins\/tg-drop\//.test(lower)) return true;

  return false;
}

function resolveExtensionRule(
  ext: string,
  requestedEncoding: 'utf8' | 'base64' | undefined,
): { ok: true; mime: string; encoding: 'utf8' | 'base64'; maxBytes: number } | { ok: false; status: number; error: string } {
  const textMime = TEXT_MIME_BY_EXT[ext];
  const imageMime = IMAGE_MIME_BY_EXT[ext];

  if (!textMime && !imageMime) {
    return { ok: false, status: 403, error: 'File extension is not allowlisted' };
  }

  if (ext === '.svg') {
    const encoding = requestedEncoding ?? 'utf8';
    const maxBytes = encoding === 'base64' ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES;
    return { ok: true, mime: 'image/svg+xml', encoding, maxBytes };
  }

  if (imageMime && !textMime) {
    if (requestedEncoding === 'utf8') {
      return { ok: false, status: 400, error: 'Binary image files require base64 encoding' };
    }
    return { ok: true, mime: imageMime, encoding: 'base64', maxBytes: MAX_IMAGE_BYTES };
  }

  const encoding = requestedEncoding ?? 'utf8';
  return { ok: true, mime: textMime ?? 'text/plain', encoding, maxBytes: MAX_TEXT_BYTES };
}

function getFsErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : '';
  }
  return '';
}

function sanitizeRealPath(rawReal: string): { ok: true; realPath: string } | { ok: false; status: number; error: string } {
  if (/^\\\\\?\\UNC\\/i.test(rawReal)) {
    return { ok: false, status: 403, error: 'Resolved UNC symlink target is forbidden' };
  }
  const stripped = /^\\\\\?\\[a-zA-Z]:\\/.test(rawReal) ? rawReal.slice(4) : rawReal;
  if (isForbiddenDeviceOrUnc(stripped)) {
    return { ok: false, status: 403, error: 'Resolved UNC or device path is forbidden' };
  }
  if (process.platform === 'win32' && (!WIN_DRIVE_ABS_RE.test(stripped) || stripped.indexOf(':', 2) !== -1)) {
    return { ok: false, status: 403, error: 'Resolved path is outside local drives' };
  }
  return { ok: true, realPath: stripped };
}

export function readLocalFileSafe(payload: FileReadPayload): SafeFileReadOutcome {
  if (typeof payload !== 'object' || payload === null || typeof payload.path !== 'string') {
    return { ok: false, status: 400, error: 'Invalid file read payload' };
  }
  if (payload.encoding !== undefined && payload.encoding !== 'utf8' && payload.encoding !== 'base64') {
    return { ok: false, status: 400, error: 'Invalid file encoding' };
  }

  const normRes = normalizeCandidatePath(payload.path);
  if (!normRes.ok) return normRes;

  if (isSensitiveFilePath(normRes.normalized)) {
    return { ok: false, status: 403, error: 'Access to sensitive file path is forbidden' };
  }

  let rawRealPath: string;
  try {
    rawRealPath = fs.realpathSync(normRes.normalized);
  } catch (err) {
    const code = getFsErrorCode(err);
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { ok: false, status: 404, error: 'File not found' };
    }
    return { ok: false, status: 403, error: 'Unable to resolve file path' };
  }

  const realRes = sanitizeRealPath(rawRealPath);
  if (!realRes.ok) return realRes;
  const realPath = realRes.realPath;

  if (isSensitiveFilePath(realPath)) {
    return { ok: false, status: 403, error: 'Access to sensitive file path is forbidden' };
  }

  const realBase = path.basename(realPath).replace(/[. ]+$/, '');
  if (!realBase || WIN_RESERVED_DEVICE_RE.test(realBase)) {
    return { ok: false, status: 403, error: 'Reserved device filenames are forbidden' };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(realPath);
  } catch (err) {
    const code = getFsErrorCode(err);
    return code === 'ENOENT'
      ? { ok: false, status: 404, error: 'File not found' }
      : { ok: false, status: 403, error: 'Unable to stat file' };
  }

  if (!stat.isFile()) {
    return { ok: false, status: 400, error: 'Path is not a regular file' };
  }

  const ext = path.extname(realPath).toLowerCase();
  const rule = resolveExtensionRule(ext, payload.encoding);
  if (!rule.ok) return rule;

  if (stat.size > rule.maxBytes) {
    return { ok: false, status: 413, error: 'Payload Too Large' };
  }

  let fd = -1;
  let contentBuf: Buffer;
  try {
    fd = fs.openSync(realPath, 'r');
    const fstat = fs.fstatSync(fd);
    if (!fstat.isFile()) {
      return { ok: false, status: 400, error: 'Path is not a regular file' };
    }
    if (fstat.size > rule.maxBytes) {
      return { ok: false, status: 413, error: 'Payload Too Large' };
    }
    const allocSize = fstat.size;
    const buf = Buffer.allocUnsafe(allocSize);
    let offset = 0;
    while (offset < allocSize) {
      const bytesRead = fs.readSync(fd, buf, offset, allocSize - offset, offset);
      if (bytesRead <= 0) break;
      offset += bytesRead;
    }
    let extraByte = 0;
    if (offset === allocSize) {
      const probe = Buffer.allocUnsafe(1);
      extraByte = fs.readSync(fd, probe, 0, 1, offset);
    }
    if (offset + extraByte > rule.maxBytes) {
      return { ok: false, status: 413, error: 'Payload Too Large' };
    }
    contentBuf = offset === allocSize ? buf : buf.subarray(0, offset);
  } catch {
    return { ok: false, status: 500, error: 'Failed to read file' };
  } finally {
    if (fd >= 0) {
      try { fs.closeSync(fd); } catch { void 0; }
    }
  }

  return {
    ok: true,
    data: {
      path: realPath,
      name: path.basename(realPath),
      ext,
      mime: rule.mime,
      size: contentBuf.byteLength,
      encoding: rule.encoding,
      content: rule.encoding === 'base64' ? contentBuf.toString('base64') : contentBuf.toString('utf8'),
    },
  };
}
