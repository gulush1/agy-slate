import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_CONFIG, mergeConfig, sanitizeConfig, sanitizeConfigPatch, type SlateConfig } from '../shared/config';

const SELF_WRITE_WINDOW_MS = 1000;
const RENAME_MAX_ATTEMPTS = 4;
const RENAME_RETRY_DELAY_MS = 15;
const RETRYABLE_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(4));

export interface ConfigStore {
  read(): SlateConfig;
  patch(rawPatch: unknown): SlateConfig;
  isRecentSelfWrite(): boolean;
  getPath(): string;
}

function getErrorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null || !('code' in err)) return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function writeAtomic(filePath: string, content: string, seq: number): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${seq}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  let renamed = false;
  try {
    for (let attempt = 0; attempt < RENAME_MAX_ATTEMPTS; attempt += 1) {
      try {
        fs.renameSync(tmpPath, filePath);
        renamed = true;
        return;
      } catch (err) {
        const code = getErrorCode(err);
        if (!code || !RETRYABLE_FS_CODES.has(code)) throw err;
        if (attempt < RENAME_MAX_ATTEMPTS - 1) {
          Atomics.wait(SLEEP_BUFFER, 0, 0, RENAME_RETRY_DELAY_MS);
          continue;
        }
        fs.writeFileSync(filePath, content, 'utf8');
        return;
      }
    }
  } finally {
    if (!renamed) {
      try { fs.unlinkSync(tmpPath); } catch { void 0; }
    }
  }
}

export function createConfigStore(configPath: string): ConfigStore {
  let lastSelfWriteAt = 0;
  let writeSeq = 0;

  const read = (): SlateConfig => {
    try {
      return sanitizeConfig(JSON.parse(fs.readFileSync(configPath, 'utf8')) as unknown);
    } catch {
      return { ...DEFAULT_CONFIG, mascots: [...DEFAULT_CONFIG.mascots] };
    }
  };

  const patch = (rawPatch: unknown): SlateConfig => {
    const next = mergeConfig(read(), sanitizeConfigPatch(rawPatch));
    writeSeq += 1;
    lastSelfWriteAt = Date.now();
    try {
      writeAtomic(configPath, `${JSON.stringify(next, null, 2)}\n`, writeSeq);
    } finally {
      lastSelfWriteAt = Date.now();
    }
    return next;
  };

  const isRecentSelfWrite = (): boolean => lastSelfWriteAt > 0 && Date.now() - lastSelfWriteAt < SELF_WRITE_WINDOW_MS;

  return { read, patch, isRecentSelfWrite, getPath: () => configPath };
}
