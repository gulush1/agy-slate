import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadTs } from './_load-ts.mjs';

const { DEFAULT_CONFIG, sanitizeConfig, sanitizeConfigPatch, mergeConfig } = await loadTs('src/shared/config.ts');
const { isEligibleTarget } = await loadTs('src/daemon/cdp.ts');
const { ALLOWED_MEMORY_ROUTES, isAllowedMemoryRoute, redactSecrets } = await loadTs('src/daemon/memory-client.ts');

describe('config schema sanitization', () => {
  it('deduplicates mascots, caps at 3, and rejects unknown species', () => {
    assert.deepEqual(sanitizeConfigPatch({ mascots: ['w', 'c', 'w', 'k', 'c'] }).mascots, ['w', 'c', 'k']);
    assert.deepEqual(sanitizeConfigPatch({ mascots: ['x', 'c', 42, 'k', 'z'] }).mascots, ['c', 'k']);
    assert.equal(sanitizeConfigPatch({ mascots: ['x', 'z'] }).mascots, undefined);
    assert.deepEqual(sanitizeConfigPatch({ mascots: [] }).mascots, []);
  });

  it('clamps mascotDozeMs to 10000..600000 and rounds finite values', () => {
    assert.equal(sanitizeConfigPatch({ mascotDozeMs: 500 }).mascotDozeMs, 10000);
    assert.equal(sanitizeConfigPatch({ mascotDozeMs: 9999999 }).mascotDozeMs, 600000);
    assert.equal(sanitizeConfigPatch({ mascotDozeMs: 45123.7 }).mascotDozeMs, 45124);
    assert.equal(sanitizeConfigPatch({ mascotDozeMs: Number.NaN }).mascotDozeMs, undefined);
    assert.equal(sanitizeConfigPatch({ mascotDozeMs: Number.POSITIVE_INFINITY }).mascotDozeMs, undefined);
    assert.equal(sanitizeConfigPatch({ mascotDozeMs: '45000' }).mascotDozeMs, undefined);
  });

  it('ignores non-boolean, invalid enum, and non-object inputs', () => {
    assert.deepEqual(sanitizeConfigPatch(null), {});
    assert.deepEqual(sanitizeConfigPatch(undefined), {});
    assert.deepEqual(sanitizeConfigPatch([]), {});
    assert.deepEqual(
      sanitizeConfigPatch({
        chatFont: 'mono',
        density: 'huge',
        perfGuard: 'true',
        pulse: 1,
        memory: null,
        flatOverview: false,
      }),
      { flatOverview: false },
    );
  });

  it('sanitizeConfig and mergeConfig preserve defaults and avoid aliasing mascots', () => {
    const clean = sanitizeConfig({ chatFont: 'sans', mascots: ['w', 'w'] });
    assert.equal(clean.chatFont, 'sans');
    assert.deepEqual(clean.mascots, ['w']);
    assert.equal(clean.density, DEFAULT_CONFIG.density);

    const merged = mergeConfig(clean, { pulse: false });
    assert.equal(merged.pulse, false);
    assert.deepEqual(merged.mascots, ['w']);
    merged.mascots.push('c');
    assert.deepEqual(clean.mascots, ['w']);
  });
});

describe('CDP target eligibility', () => {
  const ws = 'ws://127.0.0.1:9222/devtools/page/target-1';

  it('rejects non-page targets and missing debugger URLs', () => {
    assert.equal(isEligibleTarget({ type: 'iframe', title: 'Antigravity', url: 'app://antigravity/', webSocketDebuggerUrl: ws }), false);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'app://antigravity/', webSocketDebuggerUrl: '' }), false);
  });

  it('rejects internal schemes and launchpad/untitled splash targets', () => {
    const blockedUrls = [
      'devtools://devtools/bundled/inspector.html',
      'data:text/html,<h1>hi</h1>',
      'about:blank',
      'chrome://settings',
      'chrome-extension://abc/popup.html',
      'edge://settings',
      'blob:https://localhost/123',
      'plugin://foo/bar',
      'vscode-file://vscode-app/launchpad.html',
      'app://antigravity/launchpad?mode=start',
    ];
    for (const url of blockedUrls) {
      assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url, webSocketDebuggerUrl: ws }), false, url);
    }
    assert.equal(isEligibleTarget({ type: 'page', title: 'Launchpad', url: 'app://antigravity/index.html', webSocketDebuggerUrl: ws }), false);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Untitled', url: 'vscode-file://vscode-app/index.html', webSocketDebuggerUrl: ws }), false);
  });

  it('accepts vscode-file, app, and localhost Antigravity targets while rejecting /viewer and /api', () => {
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'vscode-file://vscode-app/workbench.html', webSocketDebuggerUrl: ws }), true);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'app://antigravity/index.html', webSocketDebuggerUrl: ws }), true);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'http://127.0.0.1:4123/', webSocketDebuggerUrl: ws }), true);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'https://localhost:4123/c/abc', webSocketDebuggerUrl: ws }), true);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'http://127.0.0.1:4123/viewer', webSocketDebuggerUrl: ws }), false);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'http://127.0.0.1:4123/viewer/doc', webSocketDebuggerUrl: ws }), false);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'http://127.0.0.1:4123/api/health', webSocketDebuggerUrl: ws }), false);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'http://localhost:4123/sandbox', webSocketDebuggerUrl: ws }), false);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'http://localhost:4123/stream', webSocketDebuggerUrl: ws }), false);
  });

  it('rejects arbitrary loopback HTTP dev servers and requires Antigravity title on HTTP', () => {
    assert.equal(isEligibleTarget({ type: 'page', title: 'Local Dev App', url: 'http://localhost:3000', webSocketDebuggerUrl: ws }), false);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Local Dev App', url: 'http://127.0.0.1:5000/', webSocketDebuggerUrl: ws }), false);
    assert.equal(isEligibleTarget({ type: 'page', title: '', url: 'http://127.0.0.1:5000/', webSocketDebuggerUrl: ws }), false);
    assert.equal(isEligibleTarget({ type: 'page', title: '127.0.0.1:5000', url: 'http://127.0.0.1:5000/', webSocketDebuggerUrl: ws }), false);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Local Dev App', url: 'https://localhost:3000/', webSocketDebuggerUrl: ws }), false);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'http://127.0.0.1:5000/', webSocketDebuggerUrl: ws }), true);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Project - Antigravity', url: 'http://127.0.0.1:5000/c/123', webSocketDebuggerUrl: ws }), true);
    assert.equal(isEligibleTarget({ type: 'page', title: '', url: 'https://127.0.0.1:4123/', webSocketDebuggerUrl: ws }), true);
    assert.equal(isEligibleTarget({ type: 'page', title: '127.0.0.1:4123', url: 'https://127.0.0.1:4123/', webSocketDebuggerUrl: ws }), true);
  });
});

describe('memory bridge routes and secret redaction', () => {
  const expectedRoutes = [
    ['GET', '/api/health'],
    ['GET', '/api/overview'],
    ['GET', '/api/scope'],
    ['GET', '/api/search'],
    ['POST', '/api/doc/save'],
    ['POST', '/api/doc/delete'],
    ['POST', '/api/save-fact'],
    ['POST', '/api/job/trigger'],
    ['POST', '/api/config'],
  ];

  it('allows all 9 exact routes with optional query strings', () => {
    assert.equal(ALLOWED_MEMORY_ROUTES.size, 9);
    for (const [method, route] of expectedRoutes) {
      assert.equal(isAllowedMemoryRoute(method, route), true, `${method} ${route}`);
      assert.equal(isAllowedMemoryRoute(method, `${route}?scopeId=main&limit=20`), true, `${method} ${route}?query`);
    }
  });

  it('blocks traversal, wrong methods, double slashes, and unknown routes', () => {
    assert.equal(isAllowedMemoryRoute('POST', '/api/health'), false);
    assert.equal(isAllowedMemoryRoute('GET', '/api/doc/save'), false);
    assert.equal(isAllowedMemoryRoute('GET', '/api/scope/../health'), false);
    assert.equal(isAllowedMemoryRoute('GET', '/api/../api/overview'), false);
    assert.equal(isAllowedMemoryRoute('GET', '//api/health'), false);
    assert.equal(isAllowedMemoryRoute('GET', '/api//health'), false);
    assert.equal(isAllowedMemoryRoute('GET', '/api/unknown'), false);
    assert.equal(isAllowedMemoryRoute('DELETE', '/api/doc/delete'), false);
  });

  it('strips secret tokens completely from error strings', () => {
    const token = 'mem_live_super_secret_token_987654';
    const raw = `Upstream failed using token=${token}; retry with ${token} denied`;
    const clean = redactSecrets(raw, token);
    assert.equal(clean.includes(token), false);
    assert.ok(clean.includes('Upstream failed'));
  });

  it('strips JSON-quoted token/bearer headers, bare bearer tokens, and tokens straddling char 300', () => {
    const quoted = '{"x-memory-token":"abc_secret_header_value","authorization":"Bearer eyJhbGciOi.payload.sig"}';
    const cleanQuoted = redactSecrets(quoted);
    assert.equal(cleanQuoted.includes('abc_secret_header_value'), false);
    assert.equal(cleanQuoted.includes('eyJhbGciOi.payload.sig'), false);
    assert.ok(cleanQuoted.includes('[REDACTED]'));

    const bare = 'Upstream rejected bearer sk_live_1234567890abcdef';
    const cleanBare = redactSecrets(bare);
    assert.equal(cleanBare.includes('sk_live_1234567890abcdef'), false);
    assert.ok(cleanBare.includes('[REDACTED]'));

    const boundaryToken = 'mem_boundary_token_0123456789abcdef';
    const prefix = 'x'.repeat(290);
    const rawLong = `${prefix}${boundaryToken} trailing error detail`;
    const redactedBeforeSlice = redactSecrets(rawLong, boundaryToken).slice(0, 300);
    assert.equal(redactedBeforeSlice.includes(boundaryToken), false);
    assert.equal(redactedBeforeSlice.includes('mem_boundary_'), false);
    assert.ok(redactedBeforeSlice.endsWith('[REDACTED]'));
  });
});
