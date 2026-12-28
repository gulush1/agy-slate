import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadTs } from './_load-ts.mjs';

const { DEFAULT_CONFIG, sanitizeConfig, sanitizeConfigPatch, mergeConfig } = await loadTs('src/shared/config.ts');
const { isEligibleTarget } = await loadTs('src/daemon/cdp.ts');
const { ALLOWED_MEMORY_ROUTES, isAllowedMemoryRoute, redactSecrets } = await loadTs('src/daemon/memory-client.ts');
const { readLocalFileSafe, isSensitiveFilePath } = await loadTs('src/daemon/file-reader.ts');
const { createSwarmReader } = await loadTs('src/daemon/swarm-reader.ts');
const { parseMarkdown, resolveLocalTargetPath, sanitizeMarkdownUrl } = await loadTs('src/features/md-reader/parser.ts');
const { parseModelLabelInfo } = await loadTs('src/core/model-meta.ts');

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
    assert.equal(DEFAULT_CONFIG.autoUpdate, true);
    assert.equal(clean.autoUpdate, true);
    assert.equal(sanitizeConfigPatch({ autoUpdate: false }).autoUpdate, false);
    assert.equal(sanitizeConfigPatch({ autoUpdate: 'true' }).autoUpdate, undefined);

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

describe('new v2 config, file-reader security, swarm-reader, model-meta & md-reader XSS safety', () => {
  it('migrates legacy autoUnfoldWorkedFor -> alwaysOpenChat and validates new enum keys', () => {
    assert.equal(sanitizeConfigPatch({ autoUnfoldWorkedFor: false }).alwaysOpenChat, false);
    assert.equal(sanitizeConfigPatch({ autoUnfoldWorkedFor: false, alwaysOpenChat: true }).alwaysOpenChat, true);
    assert.equal(sanitizeConfigPatch({ cornerStyle: 'sharp', homeLayout: 'classic', language: 'ru', linkTarget: 'external' }).cornerStyle, 'sharp');
    assert.equal(sanitizeConfigPatch({ cornerStyle: 'round', homeLayout: 'bad', language: 'de', linkTarget: 'tab' }).cornerStyle, undefined);
  });

  it('file-reader blocks UNC, device paths, sensitive secrets, and non-allowlisted extensions', () => {
    assert.equal(readLocalFileSafe({ path: '\\\\server\\share\\file.md' }).ok, false);
    assert.equal(readLocalFileSafe({ path: 'file://evilhost/share/doc.md' }).ok, false);
    assert.equal(readLocalFileSafe({ path: 'C:\\Users\\vital\\.env' }).ok, false);
    assert.equal(readLocalFileSafe({ path: 'C:\\Users\\vital\\.ssh\\id_rsa' }).ok, false);
    assert.equal(readLocalFileSafe({ path: 'C:\\Windows\\System32\\cmd.exe' }).ok, false);
    assert.equal(readLocalFileSafe({ path: '/C:/Users/vital/.env' }).ok, false);
    assert.equal(readLocalFileSafe({ path: '//server/share/img.png' }).ok, false);
    assert.equal(
      resolveLocalTargetPath('C:/x/doc.md', '/C:/Users/vital/shot%201.png')?.filePath,
      'C:/Users/vital/shot 1.png',
    );
    assert.equal(
      resolveLocalTargetPath('C:/x/doc.md', 'file:///C:/Users/vital/shot%201.png')?.filePath,
      'C:/Users/vital/shot 1.png',
    );
    assert.equal(isSensitiveFilePath('C:/Users/vital/.gemini/config/plugins/memory/data/api.json'), true);
    assert.equal(isSensitiveFilePath('C:/Users/vital/.gemini/config/plugins/tg-drop/state/config.json'), true);
    assert.equal(isSensitiveFilePath('C:/Users/vital/.config/gcloud/application_default_credentials.json'), true);
    assert.equal(isSensitiveFilePath('C:/Users/vital/.docker/config.json'), true);
    assert.equal(isSensitiveFilePath('C:/Users/vital/.config/gh/hosts.yml'), true);
    assert.equal(isSensitiveFilePath('C:/Users/vital/.gemini/config/plugins/memory/mcp_config.json'), true);
    assert.equal(isEligibleTarget({ type: 'page', title: 'Antigravity', url: 'file:///C:/Users/vital/.gemini/antigravity/brain/test.svg', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1' }), false);
  });

  it('swarm-reader rejects traversal/invalid conversation IDs cleanly', () => {
    const reader = createSwarmReader();
    assert.equal(reader.read({ conversationId: '../etc/passwd' }).swarm, null);
    assert.equal(reader.read({ conversationId: 'short' }).swarm, null);
  });

  it('model-meta classifies brands cleanly without effort slider hacks', () => {
    assert.equal(parseModelLabelInfo('Gemini 4 Neon Extra High').brand, 'gemini');
    assert.equal(parseModelLabelInfo('Claude Sonnet 4').brand, 'claude');
    assert.equal(parseModelLabelInfo('GPT-5 Codex').brand, 'openai');
    assert.equal(parseModelLabelInfo('Orchestrator (Carbon)').brand, 'antigravity');
  });

  it('md-reader sanitizes dangerous URLs, parses blocks, and stays linear O(N) on pathological inputs', () => {
    assert.equal(sanitizeMarkdownUrl('javascript:alert(1)', false), null);
    assert.equal(sanitizeMarkdownUrl('data:text/html,<script>1</script>', false), null);
    assert.equal(sanitizeMarkdownUrl('data:image/svg+xml;base64,PHN2Zz4=', true), null);
    assert.equal(sanitizeMarkdownUrl('//evil.example/x.png', true), null);
    assert.equal(sanitizeMarkdownUrl('https://example.com/docs', false), 'https://example.com/docs');

    const doc = parseMarkdown('---\ntitle: Demo\n---\n# Heading\n\n> [!NOTE]\n> Watch `#da6c48`.\n\n| A | B |\n| - | - |\n| 1 | 2 |\n');
    assert.equal(doc.frontmatter.length, 1);
    assert.equal(doc.headings.length, 1);
    assert.ok(doc.blocks.some((b) => b.type === 'alert' && b.kind === 'note'));
    assert.ok(doc.blocks.some((b) => b.type === 'table'));

    const start = performance.now();
    const evil = `# ${'a '.repeat(8000)}x\n\n${'['.repeat(12000)} ${'*a '.repeat(8000)}\n\n<details>\n${'<summary '.repeat(25000)}\n</details>`;
    const parsed = parseMarkdown(evil);
    assert.equal(parsed.headings.length, 1);
    assert.ok(performance.now() - start < 250, 'pathological markdown parse took too long');

    const badgeDoc = parseMarkdown('[![Build](https://example.com/badge.png)](https://example.com)\n\n[outer [doc](./readme.md)](foo bar)');
    const p0 = badgeDoc.blocks[0];
    assert.equal(p0?.type, 'paragraph');
    assert.equal(p0.inlines[0]?.type, 'link');
    assert.equal(p0.inlines[0].children[0]?.type, 'image');
    const p1 = badgeDoc.blocks[1];
    assert.equal(p1?.type, 'paragraph');
    assert.ok(p1.inlines.some((n) => n.type === 'link' && n.href === './readme.md'));
  });
});
