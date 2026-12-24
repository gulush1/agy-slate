import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(TEST_DIR, '..');
const moduleCache = new Map();

export async function loadTs(relPath) {
  const entry = path.resolve(ROOT_DIR, relPath);
  if (moduleCache.has(entry)) {
    return moduleCache.get(entry);
  }
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    packages: 'external',
    logLevel: 'silent',
  });
  const code = result.outputFiles[0].text;
  const url = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
  const mod = await import(url);
  moduleCache.set(entry, mod);
  return mod;
}
