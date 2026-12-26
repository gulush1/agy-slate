import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { formatLintReport, lintDesignSystem } from './lint-design-system.mjs';

const RUNTIME_BUDGET_BYTES = 500 * 1024;

function createCssMinifyPlugin() {
  return {
    name: 'slate-css-minify',
    setup(build) {
      build.onLoad({ filter: /\.css$/ }, async (args) => {
        const source = await fs.readFile(args.path, 'utf8');
        const transformed = await esbuild.transform(source, { loader: 'css', minify: true });
        return { contents: transformed.code, loader: 'text' };
      });
    },
  };
}

export async function buildProject(rootDir = process.cwd(), options = {}) {
  const runtimeOnly = Boolean(options.runtimeOnly);
  const lint = lintDesignSystem(rootDir);
  if (!lint.ok) {
    throw new Error(formatLintReport(lint));
  }

  const pkg = JSON.parse(await fs.readFile(path.join(rootDir, 'package.json'), 'utf8'));
  const version = String(pkg.version);
  const distDir = path.join(rootDir, 'dist');
  const runtimeOut = path.join(distDir, 'runtime.js');
  const daemonOut = path.join(distDir, 'agy-slate-daemon.mjs');
  const metaOut = path.join(distDir, 'build-meta.json');

  await fs.mkdir(distDir, { recursive: true });

  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'core', 'runtime.ts')],
    outfile: runtimeOut,
    format: 'iife',
    platform: 'browser',
    target: 'chrome130',
    bundle: true,
    minify: true,
    charset: 'utf8',
    loader: { '.css': 'text' },
    jsx: 'automatic',
    jsxImportSource: 'preact',
    define: { __SLATE_V2_VERSION__: JSON.stringify(version) },
    plugins: [createCssMinifyPlugin()],
    logLevel: 'warning',
  });

  const runtimeBuf = await fs.readFile(runtimeOut);
  const runtimeBytes = runtimeBuf.byteLength;
  if (runtimeBytes > RUNTIME_BUDGET_BYTES) {
    throw new Error(`dist/runtime.js (${runtimeBytes} bytes) exceeds ${(RUNTIME_BUDGET_BYTES / 1024).toFixed(0)} KB budget (${RUNTIME_BUDGET_BYTES} bytes)`);
  }

  const codeHash = crypto.createHash('sha256').update(runtimeBuf).digest('hex').slice(0, 16);

  let daemonBytes = 0;
  if (!runtimeOnly) {
    await esbuild.build({
      entryPoints: [path.join(rootDir, 'src', 'daemon', 'main.ts')],
      outfile: daemonOut,
      format: 'esm',
      platform: 'node',
      target: 'node22',
      bundle: true,
      minify: false,
      packages: 'external',
      define: { __SLATE_V2_VERSION__: JSON.stringify(version) },
      logLevel: 'warning',
    });
    daemonBytes = (await fs.stat(daemonOut)).size;
  }

  const builtAt = new Date().toISOString();
  const meta = { version, codeHash, runtimeBytes, daemonBytes, builtAt };
  await fs.writeFile(metaOut, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

  return { ...meta, runtimeOnly, lint };
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const runtimeOnly = process.argv.includes('--runtime-only');
  try {
    const result = await buildProject(process.cwd(), { runtimeOnly });
    console.log(formatLintReport(result.lint));
    console.log(`[build] dist/runtime.js: ${result.runtimeBytes} bytes (${(result.runtimeBytes / 1024).toFixed(1)} KB / ${(RUNTIME_BUDGET_BYTES / 1024).toFixed(1)} KB) sha256:${result.codeHash}`);
    if (result.runtimeOnly) {
      console.log('[build] dist/agy-slate-daemon.mjs: skipped (--runtime-only)');
    } else {
      console.log(`[build] dist/agy-slate-daemon.mjs: ${result.daemonBytes} bytes (${(result.daemonBytes / 1024).toFixed(1)} KB)`);
    }
    console.log(`[build] dist/build-meta.json written (v${result.version})`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
