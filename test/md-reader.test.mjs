import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const mdReader = require('../md-reader.js');
const { parseMarkdown, renderMarkdownHtml, highlightCode, createMdReaderController } = mdReader;

function countMatches(str, re) {
  const m = String(str).match(re);
  return m ? m.length : 0;
}

function stripTokSpans(html) {
  return String(html)
    .replace(/<span class="ag-tok-[a-z]+">/g, '')
    .replace(/<\/span>/g, '');
}

test('parseMarkdown parses 4-backtick carousel with 5 Windows C:/ images, captions, and nested 3-backtick code blocks', () => {
  const walkthroughMd = [
    '# Walkthrough Gallery',
    '',
    '````carousel',
    '![Hero Banner Light](C:/Users/vital/Pictures/walkthrough/01-hero-light.png)',
    '<!-- slide -->',
    '![Sidebar Navigation Dark](C:/Users/vital/Pictures/walkthrough/02-sidebar-dark.png)',
    '<!-- slide -->',
    '![Telemetry Vial 512K](C:/Users/vital/Pictures/walkthrough/03-telemetry-vial.png)',
    '<!-- slide -->',
    '![Omni File Viewer](C:/Users/vital/Pictures/walkthrough/04-omni-viewer.png)',
    '<!-- slide -->',
    '![](C:/Users/vital/Pictures/walkthrough/05-settings-modal.png)',
    '',
    'Settings Modal Fallback Caption',
    '````',
    '',
    'After carousel paragraph.',
  ].join('\n');

  const res = parseMarkdown(walkthroughMd, { lang: 'en' });
  assert.equal(res.carouselCount, 1);
  assert.equal(res.imageCount, 5);

  const html = res.html;
  assert.ok(html.includes('<div class="ag-md-carousel" data-view="slides" data-car-idx="0" data-car-total="5">'));
  assert.equal(countMatches(html, /class="ag-md-car-slide"/g), 5);
  assert.equal(countMatches(html, /class="ag-md-car-thumb"/g), 5);
  assert.ok(html.includes('<span class="ag-md-car-counter">1 / 5</span>'));
  assert.ok(html.includes('<button type="button" class="ag-md-car-view-btn" data-car-act="view">Grid</button>'));
  assert.ok(html.includes('data-car-act="prev"'));
  assert.ok(html.includes('data-car-act="next"'));

  const expectedCaptions = [
    'Hero Banner Light',
    'Sidebar Navigation Dark',
    'Telemetry Vial 512K',
    'Omni File Viewer',
    'Settings Modal Fallback Caption',
  ];
  for (let i = 0; i < expectedCaptions.length; i++) {
    const cap = expectedCaptions[i];
    assert.ok(html.includes(`data-slide-i="${i}" data-slide-cap="${cap}"`), `Missing slide ${i} caption "${cap}"`);
    assert.ok(html.includes(`<div class="ag-md-car-grid-cap">${cap}</div>`), `Missing grid caption "${cap}"`);
    assert.ok(html.includes(`title="${cap}"`), `Missing thumb tooltip "${cap}"`);
    assert.ok(html.includes(`C:/Users/vital/Pictures/walkthrough/0${i + 1}-`), `Missing Windows image path ${i + 1}`);
  }
  assert.ok(html.includes('<span class="ag-md-car-cap">Hero Banner Light</span>'));
  assert.ok(html.includes('data-ag-thumb="1"'));
  assert.ok(html.includes('<p>After carousel paragraph.</p>'));

  // Nested 3-backtick code block inside 4-backtick carousel slide must NOT close outer carousel early
  const nestedFenceMd = [
    '````carousel',
    '### Slide One Code',
    '',
    '```js',
    'const nested = "must stay inside slide 1";',
    'console.log(nested);',
    '```',
    '',
    '![Diagram One](C:/work/shots/diagram-1.png)',
    '<!-- slide -->',
    '![Diagram Two](C:/work/shots/diagram-2.png)',
    '````',
    '',
    '## Outside Heading',
    '',
    'Outside prose after carousel.',
  ].join('\n');

  const nestedRes = parseMarkdown(nestedFenceMd, { lang: 'ru' });
  assert.equal(nestedRes.carouselCount, 1);
  assert.equal(nestedRes.imageCount, 2);
  assert.equal(countMatches(nestedRes.html, /class="ag-md-car-slide"/g), 2);
  assert.ok(nestedRes.html.includes('data-lang="js"'));
  assert.ok(nestedRes.html.includes('must stay inside slide 1'));
  assert.ok(nestedRes.html.includes('data-car-act="view">Сетка</button>'));
  // Heading inside carousel should not pollute document outline headings
  assert.deepEqual(
    nestedRes.headings.map((h) => h.text),
    ['Outside Heading']
  );
  // Second slide and outside prose must be cleanly separated (not leaked raw comment or swallowed prose)
  assert.equal(nestedRes.html.includes('<!-- slide -->'), false);
  const carEndIdx = nestedRes.html.indexOf('<h2 id="ag-md-h-');
  const codeBlockIdx = nestedRes.html.indexOf('class="ag-md-codeblock"');
  assert.ok(codeBlockIdx > 0 && codeBlockIdx < carEndIdx, 'Code block must remain inside carousel before outside heading');
  assert.ok(nestedRes.html.includes('<p>Outside prose after carousel.</p>'));

  // Single-slide text-only tilde carousel: no nav arrows or thumbs strip, single slide renders cleanly
  const singleTextCar = parseMarkdown(
    '~~~~carousel\nOnly text slide\n\n~~~py\nprint("ok")\n~~~\n~~~~',
    { lang: 'en' }
  );
  assert.equal(singleTextCar.carouselCount, 1);
  assert.ok(singleTextCar.html.includes('data-car-total="1"'));
  assert.ok(singleTextCar.html.includes('<span class="ag-md-car-counter">1 / 1</span>'));
  assert.equal(singleTextCar.html.includes('ag-md-car-nav'), false);
  assert.equal(singleTextCar.html.includes('ag-md-car-thumbs'), false);
  assert.ok(singleTextCar.html.includes('data-lang="py"'));
});

test('parseMarkdown renders inline hex color swatches for valid CSS hex literals only', () => {
  const md = [
    'Palette tokens: `#F6F1E5`, `#11100F`, `#FC7D5C`, `#fff`, `#abcd`, `#11223388`, and padded ` #09F `.',
    'Non-hex code: `#nothex`, `const x = 1`, `#12`, `#12345`, `#gggggg`.',
  ].join('\n');

  const enHtml = parseMarkdown(md, { lang: 'en' }).html;
  for (const hex of ['#F6F1E5', '#11100F', '#FC7D5C', '#fff', '#abcd', '#11223388', '#09F']) {
    const expected =
      `<code class="ag-md-color" data-md-copy-hex="${hex}" title="Click to copy color">` +
      `<span class="ag-md-swatch" style="background-color:${hex}"></span>${hex}</code>`;
    assert.ok(enHtml.includes(expected), `Expected hex swatch for ${hex}`);
  }

  for (const plainCode of ['#nothex', 'const x = 1', '#12', '#12345', '#gggggg']) {
    assert.ok(enHtml.includes(`<code>${plainCode}</code>`), `Expected regular <code> for ${plainCode}`);
    assert.equal(enHtml.includes(`data-md-copy-hex="${plainCode}"`), false);
  }

  const ruHtml = parseMarkdown('Accent `#FC7D5C`', { lang: 'ru' }).html;
  assert.ok(ruHtml.includes('title="Нажмите, чтобы скопировать цвет"'));
});

test('highlightCode tokenizes JS/TS, Java, Python, CSS, JSON, Bash, SQL, Diff and escapes HTML strictly', () => {
  // JS / TS / TSX
  const tsOut = highlightCode(
    [
      '// Fetch user',
      '@Component',
      'export async function loadUser(id: number): Promise<UserInfo> {',
      '  const info: UserInfo = { label: `user-${id}`, count: 42 };',
      '  return info;',
      '}',
    ].join('\n'),
    'ts'
  );
  assert.ok(tsOut.includes('<span class="ag-tok-cm">// Fetch user</span>'));
  assert.ok(tsOut.includes('<span class="ag-tok-fn">@Component</span>'));
  assert.ok(tsOut.includes('<span class="ag-tok-kw">async</span>'));
  assert.ok(tsOut.includes('<span class="ag-tok-fn">loadUser</span>'));
  assert.ok(tsOut.includes('<span class="ag-tok-ty">Promise</span>'));
  assert.ok(tsOut.includes('<span class="ag-tok-ty">UserInfo</span>'));
  assert.ok(tsOut.includes('<span class="ag-tok-prop">label</span>'));
  assert.ok(tsOut.includes('<span class="ag-tok-str">`user-${id}`</span>'));
  assert.ok(tsOut.includes('<span class="ag-tok-num">42</span>'));

  const jsxOut = highlightCode('const view = <Badge label="ok" />;', 'tsx');
  assert.ok(jsxOut.includes('<span class="ag-tok-ty">&lt;Badge</span>'));

  // Java
  const javaOut = highlightCode(
    'public class Greeter {\n  @Override\n  public String greet(int n) {\n    return "hi";\n  }\n}',
    'java'
  );
  assert.ok(javaOut.includes('<span class="ag-tok-kw">public</span>'));
  assert.ok(javaOut.includes('<span class="ag-tok-fn">@Override</span>'));
  assert.ok(javaOut.includes('<span class="ag-tok-ty">String</span>'));
  assert.ok(javaOut.includes('<span class="ag-tok-str">&quot;hi&quot;</span>'));

  // Python
  const pyOut = highlightCode(
    '# comment\n@dataclass\ndef compute(items: List[int]) -> Optional[str]:\n  n = len(items)\n  return f"n={n}" if True else None',
    'python'
  );
  assert.ok(pyOut.includes('<span class="ag-tok-cm"># comment</span>'));
  assert.ok(pyOut.includes('<span class="ag-tok-fn">@dataclass</span>'));
  assert.ok(pyOut.includes('<span class="ag-tok-kw">def</span>'));
  assert.ok(pyOut.includes('<span class="ag-tok-ty">List</span>'));
  assert.ok(pyOut.includes('<span class="ag-tok-ty">Optional</span>'));
  assert.ok(pyOut.includes('<span class="ag-tok-fn">len</span>'));
  assert.ok(pyOut.includes('<span class="ag-tok-str">f&quot;n={n}&quot;</span>'));
  assert.ok(pyOut.includes('<span class="ag-tok-kw">True</span>'));
  assert.ok(pyOut.includes('<span class="ag-tok-kw">None</span>'));

  // CSS
  const cssOut = highlightCode(
    '/* token */\n@media (min-width: 768px) {\n  .ag-md-modal { --ag-bg: #11100F; padding: 12px; color: color-mix(in srgb, #fff 50%, transparent); }\n}',
    'css'
  );
  assert.ok(cssOut.includes('<span class="ag-tok-cm">/* token */</span>'));
  assert.ok(cssOut.includes('<span class="ag-tok-kw">@media</span>'));
  assert.ok(cssOut.includes('<span class="ag-tok-ty">.ag-md-modal</span>'));
  assert.ok(cssOut.includes('<span class="ag-tok-prop">--ag-bg</span>'));
  assert.ok(cssOut.includes('<span class="ag-tok-num">#11100F</span>'));
  assert.ok(cssOut.includes('<span class="ag-tok-num">12px</span>'));
  assert.ok(cssOut.includes('<span class="ag-tok-fn">color-mix</span>'));

  // JSON
  const jsonOut = highlightCode('{"name": "prism", "enabled": true, "ratio": -1.5, "meta": null}', 'json');
  assert.ok(jsonOut.includes('<span class="ag-tok-prop">&quot;name&quot;</span>'));
  assert.ok(jsonOut.includes('<span class="ag-tok-str">&quot;prism&quot;</span>'));
  assert.ok(jsonOut.includes('<span class="ag-tok-kw">true</span>'));
  assert.ok(jsonOut.includes('<span class="ag-tok-num">-1.5</span>'));
  assert.ok(jsonOut.includes('<span class="ag-tok-kw">null</span>'));

  // Bash
  const shOut = highlightCode('#!/usr/bin/env bash\nexport PORT=8080\nif [ -n $HOME ]; then\n  echo $HOME "ok" --verbose\nfi', 'bash');
  assert.ok(shOut.includes('<span class="ag-tok-cm">#!/usr/bin/env bash</span>'));
  assert.ok(shOut.includes('<span class="ag-tok-kw">export</span>'));
  assert.ok(shOut.includes('<span class="ag-tok-prop">$HOME</span>'));
  assert.ok(shOut.includes('<span class="ag-tok-str">&quot;ok&quot;</span>'));
  assert.ok(shOut.includes('<span class="ag-tok-ty">--verbose</span>'));
  assert.ok(shOut.includes('<span class="ag-tok-kw">fi</span>'));

  // SQL
  const sqlOut = highlightCode(
    '-- load rows\nSELECT id, LOWER(name), payload::JSONB FROM users WHERE active = 1;',
    'sql'
  );
  assert.ok(sqlOut.includes('<span class="ag-tok-cm">-- load rows</span>'));
  assert.ok(sqlOut.includes('<span class="ag-tok-kw">SELECT</span>'));
  assert.ok(sqlOut.includes('<span class="ag-tok-fn">LOWER</span>'));
  assert.ok(sqlOut.includes('<span class="ag-tok-ty">JSONB</span>'));
  assert.ok(sqlOut.includes('<span class="ag-tok-kw">FROM</span>'));
  assert.ok(sqlOut.includes('<span class="ag-tok-num">1</span>'));

  // Diff
  const diffOut = highlightCode(
    'diff --git a/a.js b/a.js\n@@ -1,3 +1,4 @@\n context\n-oldLine();\n+newLine();',
    'diff'
  );
  assert.ok(diffOut.includes('<span class="ag-tok-hdr">diff --git a/a.js b/a.js</span>'));
  assert.ok(diffOut.includes('<span class="ag-tok-hdr">@@ -1,3 +1,4 @@</span>'));
  assert.ok(diffOut.includes('<span class="ag-tok-del">-oldLine();</span>'));
  assert.ok(diffOut.includes('<span class="ag-tok-add">+newLine();</span>'));
  assert.ok(diffOut.includes('\n context\n'));

  // Strict HTML escaping across languages
  const xssPayload = '<script>alert(1)</script><img src=x onerror="alert(2)">';
  for (const lang of ['text', 'js', 'ts', 'java', 'py', 'css', 'json', 'bash', 'sql', 'diff', 'html', 'yaml', 'rust']) {
    const out = highlightCode(xssPayload, lang);
    assert.equal(out.includes('<script>'), false, `Raw <script> leaked for lang=${lang}`);
    assert.equal(out.includes('<img'), false, `Raw <img leaked for lang=${lang}`);
    const stripped = stripTokSpans(out);
    assert.equal(/[<>]/.test(stripped), false, `Unescaped < or > outside tok spans for lang=${lang}: ${stripped}`);
    assert.ok(stripped.includes('&lt;script&gt;'), `Expected escaped &lt;script&gt; for lang=${lang}`);
  }
});

test('parseMarkdown handles YAML frontmatter, headings h1..h6, GitHub alerts (en/ru), GFM tables, nested lists, figures, file links, details, and XSS sanitization', () => {
  // 1. YAML Frontmatter
  const fmDoc = [
    '---',
    'title: "Prism Spec"',
    'status: ready',
    'tags: [ui, reader, gfm]',
    'owners:',
    '  - alice',
    '  - bob',
    '---',
    '',
    '# Overview',
    '',
    'Body text.',
    '',
    '---',
    '',
    'After hr.',
  ].join('\n');
  const fmRes = parseMarkdown(fmDoc, { lang: 'en' });
  assert.deepEqual(fmRes.frontmatter, {
    title: 'Prism Spec',
    status: 'ready',
    tags: 'ui, reader, gfm',
    owners: 'alice, bob',
  });
  assert.ok(fmRes.html.includes('<div class="ag-md-frontmatter">'));
  assert.ok(fmRes.html.includes('<span class="ag-md-fm-k">title</span><span class="ag-md-fm-v">Prism Spec</span>'));
  assert.ok(fmRes.html.includes('<hr />'));
  assert.equal(fmRes.html.includes('status: ready'), false, 'Frontmatter body must be stripped from prose');

  // 2. Headings h1..h6
  const headingsDoc = [
    '# One **Bold**',
    '## Two `code`',
    '### Three ###',
    '#### Four',
    '##### Five',
    '###### Six',
  ].join('\n');
  const hRes = parseMarkdown(headingsDoc, { lang: 'en' });
  assert.equal(hRes.headings.length, 6);
  assert.deepEqual(
    hRes.headings.map((h) => h.level),
    [1, 2, 3, 4, 5, 6]
  );
  assert.equal(new Set(hRes.headings.map((h) => h.id)).size, 6);
  for (const h of hRes.headings) {
    assert.match(h.id, /^ag-md-h-\d+$/);
    assert.ok(hRes.html.includes(`<h${h.level} id="${h.id}" data-md-heading="1">`));
    assert.ok(hRes.html.includes(`<a class="ag-md-anchor" href="#${h.id}" data-md-anchor="${h.id}"`));
  }

  // 3. GitHub Alerts in EN and RU (pure Unicode Cyrillic)
  const alertsMd = [
    '> [!NOTE]',
    '> Note detail.',
    '',
    '> [!TIP]',
    '> Tip detail.',
    '',
    '> [!IMPORTANT]',
    '> Important detail.',
    '',
    '> [!WARNING]',
    '> Warning detail.',
    '',
    '> [!CAUTION]',
    '> Caution detail.',
  ].join('\n');
  const enAlerts = parseMarkdown(alertsMd, { lang: 'en' }).html;
  const ruAlerts = parseMarkdown(alertsMd, { lang: 'ru' }).html;
  const expectedAlerts = [
    ['NOTE', 'Note', 'Заметка'],
    ['TIP', 'Tip', 'Совет'],
    ['IMPORTANT', 'Important', 'Важно'],
    ['WARNING', 'Warning', 'Внимание'],
    ['CAUTION', 'Caution', 'Осторожно'],
  ];
  for (const [type, enLabel, ruLabel] of expectedAlerts) {
    assert.ok(enAlerts.includes(`<blockquote class="ag-md-alert" data-alert="${type}">`));
    assert.ok(enAlerts.includes(`<span>${enLabel}</span>`));
    assert.ok(ruAlerts.includes(`<blockquote class="ag-md-alert" data-alert="${type}">`));
    assert.ok(ruAlerts.includes(`<span>${ruLabel}</span>`));
  }
  assert.equal(/\\u04[0-9a-fA-F]{2}/.test(ruAlerts), false);

  // 4. GFM Tables with alignments & escaped pipes
  const tblMd = [
    '| Key | Align Center | Align Right |',
    '|:---|:---:|---:|',
    '| `a | b` | left \\| right | 42 |',
  ].join('\n');
  const tblHtml = parseMarkdown(tblMd, { lang: 'en' }).html;
  assert.ok(tblHtml.includes('<div class="ag-md-table-wrap">'));
  assert.ok(tblHtml.includes('<button type="button" class="ag-md-tbl-copy" data-tbl-act="copy">Copy</button>'));
  assert.ok(tblHtml.includes('<th style="text-align:center">Align Center</th>'));
  assert.ok(tblHtml.includes('<th style="text-align:right">Align Right</th>'));
  assert.ok(tblHtml.includes('<td><code>a | b</code></td>'));
  assert.ok(tblHtml.includes('<td style="text-align:center">left | right</td>'));
  assert.ok(tblHtml.includes('<td style="text-align:right">42</td>'));

  // 5. Nested lists + task checkboxes + snake_case preservation
  const listMd = [
    '- [ ] Open task for `my_var_name`',
    '- [x] Completed task with snake_case_ident',
    '  1. Nested step one',
    '  5. Nested step five',
    '    - Deep leaf',
  ].join('\n');
  const listHtml = parseMarkdown(listMd, { lang: 'en' }).html;
  assert.ok(listHtml.includes('<li class="ag-md-task" data-checked="0"><span class="ag-md-chk" aria-hidden="true"></span>'));
  assert.ok(listHtml.includes('<li class="ag-md-task" data-checked="1"><span class="ag-md-chk" aria-hidden="true"><svg'));
  assert.ok(listHtml.includes('snake_case_ident'));
  assert.equal(listHtml.includes('<em>case</em>'), false);
  assert.ok(listHtml.includes('<ol>'));
  assert.ok(listHtml.includes('<ul><li>Deep leaf</li></ul>'));

  // 6. Standalone image figure vs inline image
  const figHtml = parseMarkdown(
    '![Optical Prism Preview](C:/shots/preview.png)\n\nInline ![dot](C:/shots/dot.png) check.',
    { lang: 'en' }
  ).html;
  assert.ok(
    figHtml.includes(
      '<figure class="ag-md-figure"><img data-ag-md-img="C:/shots/preview.png" alt="Optical Prism Preview" />' +
        '<figcaption class="ag-md-figcaption">Optical Prism Preview</figcaption></figure>'
    )
  );
  assert.ok(figHtml.includes('<p>Inline <img data-ag-md-img="C:/shots/dot.png" alt="dot" /> check.</p>'));

  // 7. Local file:/// links with #L10-L45
  const linkMd = [
    '[md-reader.js](file:///C:/Users/vital/.gemini/antigravity/scratch/obsidian-prism/md-reader.js#L10-L45)',
    'and [cdp.js#L50](C:/repo/cdp.js#L50)',
    'and [docs](https://example.com/guide).',
  ].join(' ');
  const linkHtml = parseMarkdown(linkMd, { lang: 'en' }).html;
  assert.ok(
    linkHtml.includes(
      'class="ag-md-file-link" data-ag-md-link="file:///C:/Users/vital/.gemini/antigravity/scratch/obsidian-prism/md-reader.js#L10-L45"'
    )
  );
  assert.ok(linkHtml.includes('<span>md-reader.js</span><span class="ag-md-line-badge">L10-L45</span>'));
  assert.ok(linkHtml.includes('<span>cdp.js</span><span class="ag-md-line-badge">L50</span>'));
  assert.ok(linkHtml.includes('<a href="#" data-ag-md-link="https://example.com/guide" rel="noopener noreferrer">docs</a>'));

  // 8. Collapsible <details><summary>
  const detMd = [
    '<details>',
    '<summary>Inspect trace</summary>',
    '',
    'Inside detail paragraph.',
    '',
    '</details>',
    '',
    '<details open>',
    '<summary>Already open</summary>',
    '',
    '- item a',
    '',
    '</details>',
  ].join('\n');
  const detHtml = parseMarkdown(detMd, { lang: 'en' }).html;
  assert.ok(
    detHtml.includes(
      '<details class="ag-md-details"><summary class="ag-md-summary">Inspect trace</summary>' +
        '<div class="ag-md-details-body"><p>Inside detail paragraph.</p></div></details>'
    )
  );
  assert.ok(detHtml.includes('<details class="ag-md-details" open><summary class="ag-md-summary">Already open</summary>'));

  // 9. Strict XSS checks
  const xssMd = [
    '---',
    'evil: <script>alert(1)</script>',
    '---',
    '',
    '# <script>alert(1)</script>',
    '',
    '<script>alert(1)</script>',
    '',
    '<img src="x" onerror="alert(1)">',
    '',
    '[click](javascript:alert(1)) [caps](JaVaScRiPt:alert(1)) [vb](vbscript:msgbox(1)) [data](data:text/html,<script>alert(1)</script>)',
    '',
    '![x](javascript:alert(1)) ![svg](data:image/svg+xml;base64,PHN2Zz4=) ![html](data:text/html;base64,PHNjcmlwdD4=)',
    '',
    '<details onmouseover="alert(1)"><summary onclick="alert(2)">bad</summary></details>',
  ].join('\n');
  const xssRes = parseMarkdown(xssMd, { lang: 'en' });
  const xssHtml = xssRes.html;
  for (const forbidden of [
    '<script',
    '<img',
    '<details',
    'javascript:',
    'JaVaScRiPt:',
    'vbscript:',
    'data:text/html',
    'data:image/svg+xml',
  ]) {
    assert.equal(xssHtml.includes(forbidden), false, `Forbidden XSS vector leaked: ${forbidden}`);
  }
  assert.equal(/<[a-z][^>]*\son[a-z]+\s*=/i.test(xssHtml), false, 'Inline event handler attribute leaked into HTML tag');
  assert.ok(xssHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(xssHtml.includes('&lt;img src=&quot;x&quot; onerror=&quot;alert(1)&quot;&gt;'));
  assert.ok(xssHtml.includes('&lt;details onmouseover=&quot;alert(1)&quot;&gt;'));
  assert.ok(xssHtml.includes('click'), 'Safe label text from blocked link should remain visible');

  // 10. Empty input & renderMarkdownHtml convenience parity
  assert.deepEqual(parseMarkdown('   \r\n  '), {
    html: '',
    headings: [],
    wordCount: 0,
    readMins: 0,
    frontmatter: {},
    imageCount: 0,
    carouselCount: 0,
  });
  assert.equal(renderMarkdownHtml('# Parity Check\n\nText.', { lang: 'en' }), parseMarkdown('# Parity Check\n\nText.', { lang: 'en' }).html);
});

test('md-reader.js exports createMdReaderController cleanly and has zero \\u04xx escapes', () => {
  assert.equal(typeof parseMarkdown, 'function');
  assert.equal(typeof renderMarkdownHtml, 'function');
  assert.equal(typeof highlightCode, 'function');
  assert.equal(typeof createMdReaderController, 'function');
  assert.equal(globalThis.__agPrismMdReader?.createMdReaderController, createMdReaderController);

  const ctl = createMdReaderController();
  assert.deepEqual(
    Object.keys(ctl).sort(),
    ['closeLightbox', 'closeMarkdown', 'destroy', 'install', 'isOpen', 'openLightbox', 'openMarkdown']
  );
  for (const fn of Object.values(ctl)) {
    assert.equal(typeof fn, 'function');
  }
  assert.equal(ctl.isOpen(), false);
  assert.equal(ctl.isOpen('md'), false);
  assert.equal(ctl.isOpen('lb'), false);
  assert.doesNotThrow(() => ctl.install());
  assert.doesNotThrow(() => ctl.destroy());

  // Mocked window listener lifecycle smoke check
  const listeners = new Map();
  const winMock = {
    addEventListener(ev, fn) {
      listeners.set(ev, fn);
    },
    removeEventListener(ev, fn) {
      if (listeners.get(ev) === fn) listeners.delete(ev);
    },
  };
  const wired = createMdReaderController({ W: winMock, D: null });
  wired.install();
  assert.equal(listeners.has('click'), true);
  assert.equal(listeners.has('keydown'), true);
  wired.destroy();
  assert.equal(listeners.size, 0);
  assert.equal(wired.isOpen(), false);

  const mdReaderSrc = fs.readFileSync(path.join(ROOT_DIR, 'md-reader.js'), 'utf8');
  assert.equal(/\\u04[0-9a-fA-F]{2}/.test(mdReaderSrc), false, 'md-reader.js must contain zero \\u04xx escapes');
  assert.equal(mdReaderSrc.includes("behavior: 'nearest'"), false, "md-reader.js must not use invalid behavior: 'nearest'");
});

test('renderMarkdownHtml preserves backslashes inside inline code and handles escaped backticks outside code', () => {
  assert.equal(
    renderMarkdownHtml('`const re = /\\*\\d+/;`', { lang: 'en' }),
    '<p><code>const re = /\\*\\d+/;</code></p>'
  );
  assert.equal(
    renderMarkdownHtml('`C:\\_temp\\file\\.txt`', { lang: 'en' }),
    '<p><code>C:\\_temp\\file\\.txt</code></p>'
  );
  assert.equal(
    renderMarkdownHtml('Use `\\` as separator and `next`', { lang: 'en' }),
    '<p>Use <code>\\</code> as separator and <code>next</code></p>'
  );
  assert.equal(
    renderMarkdownHtml('Escaped \\`foo\\` and literal \\\\`code` and ``a ` b`` and `<kbd>x</kbd>`', { lang: 'en' }),
    '<p>Escaped `foo` and literal \\<code>code</code> and <code>a ` b</code> and <code>&lt;kbd&gt;x&lt;/kbd&gt;</code></p>'
  );
});

test('highlightCode tokenizes SH_KW declare and SQL_KW COALESCE / MATERIALIZED without leading-space typos', () => {
  const shOut = highlightCode('declare -a items=(one two)', 'bash');
  assert.ok(shOut.includes('<span class="ag-tok-kw">declare</span>'), `Expected declare keyword token in: ${shOut}`);

  const sqlOut = highlightCode('CREATE MATERIALIZED VIEW v AS SELECT COALESCE(a, 0) FROM t;', 'sql');
  assert.ok(sqlOut.includes('<span class="ag-tok-kw">MATERIALIZED</span>'), `Expected MATERIALIZED token in: ${sqlOut}`);
  assert.ok(sqlOut.includes('<span class="ag-tok-kw">COALESCE</span>'), `Expected COALESCE token in: ${sqlOut}`);
});

function createReaderTestDom() {
  const VOID = new Set(['img', 'br', 'hr', 'input']);
  const decodeEnt = (t) =>
    String(t)
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');

  class MiniNode {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.childNodes = [];
      this.parentNode = null;
      this.parentElement = null;
      this.isConnected = false;
    }
    _syncConn(conn) {
      this.isConnected = conn;
      for (const ch of this.childNodes) ch._syncConn(conn);
    }
  }

  class MiniText extends MiniNode {
    constructor(val) {
      super(3);
      this.nodeValue = String(val ?? '');
    }
    get textContent() {
      return this.nodeValue;
    }
    set textContent(v) {
      this.nodeValue = String(v ?? '');
    }
    remove() {
      if (this.parentNode) {
        this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this);
      }
      this.parentNode = null;
      this.parentElement = null;
      this._syncConn(false);
    }
  }

  class MiniFrag extends MiniNode {
    constructor() {
      super(11);
    }
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      child.parentElement = null;
      this.childNodes.push(child);
      return child;
    }
  }

  class MiniEl extends MiniNode {
    constructor(tagName) {
      super(1);
      this.tagName = String(tagName || 'div').toUpperCase();
      this._attrs = new Map();
      this.listeners = new Map();
      this.style = { cssText: '', transform: '', display: '' };
      this.hidden = false;
      this.tabIndex = 0;
      this.open = false;
      this.disabled = false;
      this.value = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.scrollHeight = 400;
      this.clientHeight = 400;
      this.scrollWidth = 300;
      this.clientWidth = 300;
      this.scrollCalls = [];
      this.classList = {
        _set: new Set(),
        add: (...cls) => {
          for (const c of cls) if (c) this.classList._set.add(c);
          this._attrs.set('class', Array.from(this.classList._set).join(' '));
        },
        remove: (...cls) => {
          for (const c of cls) this.classList._set.delete(c);
          this._attrs.set('class', Array.from(this.classList._set).join(' '));
        },
        contains: (c) => this.classList._set.has(c),
      };
    }
    get children() {
      return this.childNodes.filter((c) => c.nodeType === 1);
    }
    get id() {
      return this._attrs.get('id') || '';
    }
    set id(v) {
      this._attrs.set('id', String(v));
    }
    get className() {
      return this._attrs.get('class') || '';
    }
    set className(v) {
      this.classList._set = new Set(String(v || '').split(/\s+/).filter(Boolean));
      this._attrs.set('class', String(v || ''));
    }
    get src() {
      return this._attrs.get('src') || '';
    }
    set src(v) {
      this._attrs.set('src', String(v ?? ''));
    }
    get alt() {
      return this._attrs.get('alt') || '';
    }
    set alt(v) {
      this._attrs.set('alt', String(v ?? ''));
    }
    get textContent() {
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.childNodes = [];
      const txt = String(v ?? '');
      if (txt) this.appendChild(new MiniText(txt));
    }
    set innerHTML(html) {
      this.childNodes = [];
      const str = String(html ?? '');
      if (!str) return;
      const stack = [this];
      const tokRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*?)(\/?)>|([^<]+)/g;
      let m;
      while ((m = tokRe.exec(str)) !== null) {
        const cur = stack[stack.length - 1];
        if (m[5] !== undefined) {
          cur.appendChild(new MiniText(decodeEnt(m[5])));
          continue;
        }
        const [, isClose, tag, attrsStr, selfClose] = m;
        if (isClose) {
          for (let i = stack.length - 1; i > 0; i--) {
            if (stack[i].tagName === tag.toUpperCase()) {
              stack.length = i;
              break;
            }
          }
          continue;
        }
        const el = new MiniEl(tag);
        const attrRe = /([a-zA-Z0-9:_-]+)(?:="([^"]*)")?/g;
        let am;
        while ((am = attrRe.exec(attrsStr)) !== null) {
          el.setAttribute(am[1], decodeEnt(am[2] ?? ''));
          if (am[1] === 'open') el.open = true;
        }
        cur.appendChild(el);
        if (!selfClose && !VOID.has(tag.toLowerCase())) stack.push(el);
      }
    }
    setAttribute(k, v) {
      const key = String(k);
      if (key === 'class') this.className = v;
      else this._attrs.set(key, String(v));
    }
    getAttribute(k) {
      return this._attrs.has(String(k)) ? this._attrs.get(String(k)) : null;
    }
    hasAttribute(k) {
      return this._attrs.has(String(k));
    }
    removeAttribute(k) {
      this._attrs.delete(String(k));
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const sub of [...child.childNodes]) this.appendChild(sub);
        child.childNodes = [];
        return child;
      }
      child.parentNode = this;
      child.parentElement = this;
      this.childNodes.push(child);
      child._syncConn(this.isConnected);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        this.appendChild(typeof n === 'string' ? new MiniText(n) : n);
      }
    }
    replaceChild(newChild, oldChild) {
      const idx = this.childNodes.indexOf(oldChild);
      if (idx === -1) return oldChild;
      const ins = newChild.nodeType === 11 ? [...newChild.childNodes] : [newChild];
      for (const c of ins) {
        c.parentNode = this;
        c.parentElement = this;
        c._syncConn(this.isConnected);
      }
      this.childNodes.splice(idx, 1, ...ins);
      oldChild.parentNode = null;
      oldChild.parentElement = null;
      oldChild._syncConn(false);
      return oldChild;
    }
    replaceWith(rep) {
      if (this.parentNode) this.parentNode.replaceChild(rep, this);
    }
    remove() {
      if (this.parentNode) {
        this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this);
      }
      this.parentNode = null;
      this.parentElement = null;
      this._syncConn(false);
    }
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
      this.listeners.get(ev).add(fn);
    }
    removeEventListener(ev, fn) {
      this.listeners.get(ev)?.delete(fn);
    }
    dispatchEvent(ev) {
      const evt = { type: ev?.type, target: this, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of this.listeners.get(evt.type) || []) fn(evt);
      return true;
    }
    focus() {
      doc.activeElement = this;
    }
    select() {}
    scrollIntoView(opts) {
      this.scrollCalls.push(opts);
    }
    getBoundingClientRect() {
      return { top: 100, bottom: 320, left: 0, right: 500, width: 500, height: 220 };
    }
    _matchesToken(raw) {
      let s = raw.trim();
      if (!s) return false;
      const notM = /:not\(([^)]+)\)/.exec(s);
      if (notM) {
        if (this._matchesToken(notM[1])) return false;
        s = s.replace(notM[0], '');
      }
      const attrs = [];
      s = s.replace(/\[([^\]=]+)(?:="([^"]*)")?\]/g, (_, k, v) => {
        attrs.push([k, v]);
        return '';
      });
      for (const [k, v] of attrs) {
        if (!this.hasAttribute(k)) return false;
        if (v !== undefined && this.getAttribute(k) !== v) return false;
      }
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.includes('.')) {
        const [tag, ...classes] = s.split('.');
        if (tag && this.tagName !== tag.toUpperCase()) return false;
        return classes.every((c) => this.classList.contains(c));
      }
      return !s || this.tagName === s.toUpperCase();
    }
    matches(selector) {
      return String(selector)
        .split(',')
        .some((part) => this._matchesToken(part));
    }
    closest(selector) {
      for (let cur = this; cur; cur = cur.parentElement) {
        if (cur.matches?.(selector)) return cur;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (ch.matches(selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const root = new MiniEl('html');
  const body = new MiniEl('body');
  root.isConnected = true;
  root.appendChild(body);

  const winListeners = new Map();
  const doc = {
    documentElement: root,
    body,
    activeElement: body,
    createElement: (tag) => new MiniEl(tag),
    createTextNode: (txt) => new MiniText(txt),
    createDocumentFragment: () => new MiniFrag(),
    getElementById: (id) => root.querySelector(`#${id}`),
    querySelector: (sel) => root.querySelector(sel),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
  };
  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: (ev, fn) => {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener: (ev, fn) => {
      winListeners.get(ev)?.delete(fn);
    },
    emitKey(opts) {
      let prevented = false;
      const ev = {
        key: '',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault() {
          prevented = true;
        },
        stopPropagation() {},
        stopImmediatePropagation() {},
        ...opts,
      };
      for (const fn of winListeners.get('keydown') || []) fn(ev);
      return prevented;
    },
  };
  return { doc, win, root, body };
}

test('controller revealHit opens nested details and scrolls with behavior: instant, and keyboard guards ignore modified keys', async () => {
  const { doc, win } = createReaderTestDom();
  const ctl = createMdReaderController({ W: win, D: doc, getLang: () => 'en' });
  ctl.install();

  const md = [
    '````carousel',
    '![Slide One](https://example.com/1.png)',
    '<!-- slide -->',
    '![Slide Two](https://example.com/2.png)',
    '````',
    '',
    '<details>',
    '<summary>Outer</summary>',
    '',
    '<details>',
    '<summary>Inner</summary>',
    '',
    'Hidden needle text.',
    '',
    '</details>',
    '',
    '</details>',
  ].join('\n');

  await ctl.openMarkdown({ content: md, title: 'Nested Test' });
  const modal = doc.getElementById('ag-prism-md-modal');
  assert.ok(modal);

  // Shift+ArrowRight must NOT flip carousel slides during text selection
  const car = modal.querySelector('.ag-md-carousel');
  assert.equal(car.getAttribute('data-car-idx'), '0');
  win.emitKey({ key: 'ArrowRight', shiftKey: true });
  assert.equal(car.getAttribute('data-car-idx'), '0');
  win.emitKey({ key: 'ArrowRight' });
  assert.equal(car.getAttribute('data-car-idx'), '1');

  // Ctrl+F -> find needle inside nested <details> -> opens ALL ancestor details + behavior: 'instant'
  win.emitKey({ key: 'f', ctrlKey: true });
  const findInput = modal.querySelector('.ag-prism-md-find-input');
  findInput.value = 'needle';
  findInput.dispatchEvent({ type: 'input' });

  const detailsList = modal.querySelectorAll('details.ag-md-details');
  assert.equal(detailsList.length, 2);
  assert.equal(detailsList[0].open, true, 'Outer details must open');
  assert.equal(detailsList[1].open, true, 'Inner details must open');

  const hit = modal.querySelector('mark.ag-md-hit');
  assert.ok(hit);
  assert.deepEqual(hit.scrollCalls[0], { block: 'center', inline: 'nearest', behavior: 'instant' });

  // Lightbox modifier guards: Shift/Ctrl arrows and Ctrl+0 must be ignored
  ctl.openLightbox(
    [
      { directSrc: 'https://example.com/1.png', name: 'One' },
      { directSrc: 'https://example.com/2.png', name: 'Two' },
    ],
    0
  );
  const lb = doc.getElementById('ag-prism-img-lightbox');
  assert.ok(lb);
  assert.equal(win.emitKey({ key: 'ArrowRight', shiftKey: true }), false);
  assert.equal(win.emitKey({ key: 'ArrowRight', ctrlKey: true }), false);
  assert.equal(win.emitKey({ key: '0', ctrlKey: true }), false);
  assert.equal(lb.querySelector('.ag-prism-lb-meta').textContent, '1/2');
  assert.equal(win.emitKey({ key: 'ArrowRight' }), true);
  assert.equal(lb.querySelector('.ag-prism-lb-meta').textContent, '2/2');
  assert.equal(win.emitKey({ key: '0' }), true);

  ctl.destroy();
  assert.equal(doc.getElementById('ag-prism-img-lightbox'), null);
  assert.equal(doc.getElementById('ag-prism-md-modal'), null);
  assert.equal(doc.documentElement.hasAttribute('data-ag-lb-open'), false);
});

test('controller cleans orphaned modals, resolves relative rawPath for inline content, and prevents blob leaks after destroy()', async () => {
  const { doc, win, root, body } = createReaderTestDom();

  // Pre-existing orphans & stale root attribute before install/destroy
  const orphanLb = doc.createElement('div');
  orphanLb.id = 'ag-prism-img-lightbox';
  const orphanMd = doc.createElement('div');
  orphanMd.id = 'ag-prism-md-modal';
  body.append(orphanLb, orphanMd);
  root.setAttribute('data-ag-lb-open', '1');

  let resolveRead;
  const readCalls = [];
  const sourceEl = doc.createElement('button');
  sourceEl.__reactFiber1 = {
    memoizedProps: {
      value: {
        readFile({ uri }) {
          readCalls.push(uri);
          return new Promise((res) => {
            resolveRead = res;
          });
        },
      },
    },
    return: null,
  };
  body.appendChild(sourceEl);

  const origCreateObjUrl = URL.createObjectURL;
  let createBlobCalls = 0;
  URL.createObjectURL = () => {
    createBlobCalls++;
    return 'blob:test';
  };

  try {
    const ctl = createMdReaderController({ W: win, D: doc, getLang: () => 'en' });
    ctl.install();

    await ctl.openMarkdown({
      el: sourceEl,
      content: '![Local Shot](./shot.png)',
      rawPath: 'C:/docs/guide.md',
      title: 'Inline Doc',
    });

    assert.equal(body.children.filter((c) => c.id === 'ag-prism-md-modal').length, 1);
    assert.ok(readCalls.some((u) => u === 'file:///C:/docs/shot.png'), `Expected relative path resolved against rawPath, got: ${JSON.stringify(readCalls)}`);

    // Destroy while readFile is still pending, then resolve readFile -> must NOT create blob URL
    ctl.destroy();
    assert.equal(doc.getElementById('ag-prism-img-lightbox'), null);
    assert.equal(doc.getElementById('ag-prism-md-modal'), null);
    assert.equal(root.hasAttribute('data-ag-lb-open'), false);

    resolveRead({ content: new Uint8Array([1, 2, 3]) });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(createBlobCalls, 0, 'Destroyed controller must not allocate blob: URLs for late reads');
  } finally {
    URL.createObjectURL = origCreateObjUrl;
  }
});
