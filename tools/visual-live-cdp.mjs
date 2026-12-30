import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = path.join(ROOT_DIR, '.visual-captures', 'latest');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// CLI argument parsing
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const args = {
    out: DEFAULT_OUT,
    tag: '',
    target: '',
    only: null,
    zoom: 4,
    diffDir: '',
    noOverlays: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) args.out = path.resolve(argv[++i]);
    else if (a === '--tag' && argv[i + 1]) args.tag = String(argv[++i]).replace(/[^a-zA-Z0-9._-]/g, '');
    else if (a === '--target' && argv[i + 1]) args.target = String(argv[++i]);
    else if (a === '--only' && argv[i + 1]) {
      args.only = new Set(String(argv[++i]).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
    } else if (a === '--zoom' && argv[i + 1]) {
      const z = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(z) && z >= 1 && z <= 12) args.zoom = z;
    } else if (a === '--diff' && argv[i + 1]) args.diffDir = path.resolve(argv[++i]);
    else if (a === '--no-overlays') args.noOverlays = true;
  }
  return args;
}

const want = (args, key) => !args.only || args.only.has(key);

// ---------------------------------------------------------------------------
// Zero-dependency 8-bit RGB/RGBA PNG decode, crop, nearest-neighbor zoom, diff
// ---------------------------------------------------------------------------
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) {
    throw new Error('Invalid PNG signature');
  }
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idats = [];

  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      const interlace = data[12];
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
        throw new Error(`Unsupported PNG format: depth=${bitDepth} color=${colorType} interlace=${interlace}`);
      }
    } else if (type === 'IDAT') {
      idats.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const recon = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    const prevOut = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const f = raw[rowIn + x];
      const a = x >= bpp ? recon[rowOut + x - bpp] : 0;
      const b = y > 0 ? recon[prevOut + x] : 0;
      const c = (x >= bpp && y > 0) ? recon[prevOut + x - bpp] : 0;
      let val;
      if (filter === 0) val = f;
      else if (filter === 1) val = (f + a) & 0xff;
      else if (filter === 2) val = (f + b) & 0xff;
      else if (filter === 3) val = (f + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (f + paeth(a, b, c)) & 0xff;
      else throw new Error(`Unknown PNG filter ${filter}`);
      recon[rowOut + x] = val;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  if (bpp === 4) {
    rgba.set(recon);
  } else {
    for (let i = 0, j = 0; i < recon.length; i += 3, j += 4) {
      rgba[j] = recon[i];
      rgba[j + 1] = recon[i + 1];
      rgba[j + 2] = recon[i + 2];
      rgba[j + 3] = 255;
    }
  }
  return { width, height, data: rgba };
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const body = Buffer.concat([tag, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(img) {
  const { width, height, data } = img;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function cropImg(img, rx, ry, rw, rh) {
  const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(rx)));
  const y0 = Math.max(0, Math.min(img.height - 1, Math.floor(ry)));
  const x1 = Math.max(x0 + 1, Math.min(img.width, Math.ceil(rx + rw)));
  const y1 = Math.max(y0 + 1, Math.min(img.height, Math.ceil(ry + rh)));
  const w = x1 - x0;
  const h = y1 - y0;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcOff = ((y0 + y) * img.width + x0) * 4;
    out.set(img.data.subarray(srcOff, srcOff + w * 4), y * w * 4);
  }
  return { width: w, height: h, data: out };
}

function zoomNearest(img, factor) {
  if (factor <= 1) return img;
  const w = img.width * factor;
  const h = img.height * factor;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < img.height; y++) {
    const row = new Uint8Array(w * 4);
    for (let x = 0; x < img.width; x++) {
      const s = (y * img.width + x) * 4;
      const r = img.data[s];
      const g = img.data[s + 1];
      const b = img.data[s + 2];
      const a = img.data[s + 3];
      for (let dx = 0; dx < factor; dx++) {
        const d = (x * factor + dx) * 4;
        row[d] = r;
        row[d + 1] = g;
        row[d + 2] = b;
        row[d + 3] = a;
      }
    }
    for (let dy = 0; dy < factor; dy++) {
      out.set(row, (y * factor + dy) * w * 4);
    }
  }
  return { width: w, height: h, data: out };
}

function composeSheet(panels, pad = 16, bg = [18, 18, 20, 255], border = [56, 56, 62, 255]) {
  if (panels.length === 0) return null;
  const maxW = Math.max(...panels.map((p) => p.img.width));
  const totalW = maxW + pad * 2 + 2;
  const totalH = panels.reduce((acc, p) => acc + p.img.height + 2 + pad, pad);
  const data = new Uint8Array(totalW * totalH * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = bg[0];
    data[i + 1] = bg[1];
    data[i + 2] = bg[2];
    data[i + 3] = bg[3];
  }
  let cy = pad;
  for (const p of panels) {
    const { width: pw, height: ph, data: pd } = p.img;
    const bx = pad;
    const by = cy;
    // 1px border box
    for (let x = bx; x < bx + pw + 2; x++) {
      for (const y of [by, by + ph + 1]) {
        const o = (y * totalW + x) * 4;
        data[o] = border[0]; data[o + 1] = border[1]; data[o + 2] = border[2]; data[o + 3] = border[3];
      }
    }
    for (let y = by; y < by + ph + 2; y++) {
      for (const x of [bx, bx + pw + 1]) {
        const o = (y * totalW + x) * 4;
        data[o] = border[0]; data[o + 1] = border[1]; data[o + 2] = border[2]; data[o + 3] = border[3];
      }
    }
    for (let y = 0; y < ph; y++) {
      const dst = ((by + 1 + y) * totalW + (bx + 1)) * 4;
      const src = y * pw * 4;
      data.set(pd.subarray(src, src + pw * 4), dst);
    }
    cy += ph + 2 + pad;
  }
  return { width: totalW, height: totalH, data };
}

function diffImages(baseImg, curImg, threshold = 8) {
  const w = Math.max(baseImg.width, curImg.width);
  const h = Math.max(baseImg.height, curImg.height);
  const out = new Uint8Array(w * h * 4);
  let changed = 0;
  const total = w * h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inB = x < baseImg.width && y < baseImg.height;
      const inC = x < curImg.width && y < curImg.height;
      const o = (y * w + x) * 4;
      if (!inB || !inC) {
        changed++;
        out[o] = 255; out[o + 1] = 64; out[o + 2] = 96; out[o + 3] = 255;
        continue;
      }
      const bi = (y * baseImg.width + x) * 4;
      const ci = (y * curImg.width + x) * 4;
      const dr = Math.abs(baseImg.data[bi] - curImg.data[ci]);
      const dg = Math.abs(baseImg.data[bi + 1] - curImg.data[ci + 1]);
      const db = Math.abs(baseImg.data[bi + 2] - curImg.data[ci + 2]);
      if (Math.max(dr, dg, db) > threshold) {
        changed++;
        out[o] = 255; out[o + 1] = 56; out[o + 2] = 92; out[o + 3] = 255;
      } else {
        out[o] = Math.round(curImg.data[ci] * 0.35);
        out[o + 1] = Math.round(curImg.data[ci + 1] * 0.35);
        out[o + 2] = Math.round(curImg.data[ci + 2] * 0.35);
        out[o + 3] = 255;
      }
    }
  }
  return {
    changedPixels: changed,
    totalPixels: total,
    changedPct: Number(((changed / Math.max(1, total)) * 100).toFixed(3)),
    diffImg: { width: w, height: h, data: out },
  };
}

// ---------------------------------------------------------------------------
// CDP client & target discovery
// ---------------------------------------------------------------------------
function discoverCdpPort() {
  if (process.env.AG_CDP_PORT && /^\d+$/.test(process.env.AG_CDP_PORT.trim())) {
    return Number.parseInt(process.env.AG_CDP_PORT.trim(), 10);
  }
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const portFile = path.join(appData, 'Antigravity', 'DevToolsActivePort');
  const firstLine = fs.readFileSync(portFile, 'utf8').split(/\r?\n/, 1)[0]?.trim() ?? '';
  if (!/^\d+$/.test(firstLine)) throw new Error(`Invalid DevToolsActivePort: ${firstLine}`);
  return Number.parseInt(firstLine, 10);
}

async function listLiveTargets(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`CDP /json/list failed: HTTP ${res.status}`);
  const list = await res.json();
  return list.filter(
    (t) =>
      t &&
      t.type === 'page' &&
      typeof t.webSocketDebuggerUrl === 'string' &&
      typeof t.url === 'string' &&
      !/^(?:file|devtools|data|about|chrome|chrome-extension|edge|blob|plugin):/i.test(t.url) &&
      !/\/launchpad(?:\.html)?(?:[?#]|$)/i.test(t.url) &&
      (/^(?:vscode-file|app):\/\//i.test(t.url) || /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])/i.test(t.url)),
  );
}

class MiniCdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.id = 0;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP WS timeout')), 5000);
      this.ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      this.ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP WS error')); }, { once: true });
      this.ws.addEventListener('message', (ev) => {
        if (typeof ev.data !== 'string') return;
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(p.timer);
          if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
          else p.resolve(msg.result);
        }
      });
    });
  }
  send(method, params = {}, timeoutMs = 12000) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval exception');
    }
    return res?.result?.value;
  }
  async screenshotBuffer(clip = null) {
    const params = { format: 'png', fromSurface: true };
    if (clip) params.clip = { x: clip.x, y: clip.y, width: clip.width, height: clip.height, scale: clip.scale ?? 1 };
    const res = await this.send('Page.captureScreenshot', params, 15000);
    return Buffer.from(res.data, 'base64');
  }
  async mouseMove(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 });
  }
  async clickPoint(x, y) {
    await this.mouseMove(x, y);
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
  async pressEscape() {
    await this.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  }
  close() {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('CDP session closed'));
    }
    this.pending.clear();
    try { this.ws?.close(); } catch { /* noop */ }
  }
}

// ---------------------------------------------------------------------------
// DOM geometry probe inside live Antigravity window
// ---------------------------------------------------------------------------
const GEOMETRY_PROBE_EXPR = `(() => {
  const isVis = (el) => {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  const rect = (el, pad = 0) => {
    if (!el || !isVis(el)) return null;
    const r = el.getBoundingClientRect();
    const x = Math.max(0, r.left - pad);
    const y = Math.max(0, r.top - pad);
    const right = Math.min(window.innerWidth, r.right + pad);
    const bottom = Math.min(window.innerHeight, r.bottom + pad);
    return { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) };
  };
  const unionRect = (els, pad = 0) => {
    const rs = els.filter(isVis).map((el) => el.getBoundingClientRect());
    if (!rs.length) return null;
    const left = Math.max(0, Math.min(...rs.map((r) => r.left)) - pad);
    const top = Math.max(0, Math.min(...rs.map((r) => r.top)) - pad);
    const right = Math.min(window.innerWidth, Math.max(...rs.map((r) => r.right)) + pad);
    const bottom = Math.min(window.innerHeight, Math.max(...rs.map((r) => r.bottom)) + pad);
    return { x: left, y: top, w: Math.max(1, right - left), h: Math.max(1, bottom - top) };
  };
  const center = (el) => {
    if (!el || !isVis(el)) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  };

  const sidebarList = document.querySelector('[data-testid="conversation-list-sidebar"]');
  let sidebarCol = sidebarList?.closest('.bg-sidebar') || sidebarList?.closest('aside') || sidebarList || null;
  while (sidebarCol && sidebarCol.parentElement && sidebarCol.getBoundingClientRect().height < window.innerHeight * 0.85 && sidebarCol.parentElement.getBoundingClientRect().width < window.innerWidth * 0.4) {
    sidebarCol = sidebarCol.parentElement;
  }
  const navIcons = ['new-conversation-button', 'automations-button', 'plugins-button']
    .map((id) => document.querySelector(\`[data-testid="\${id}"]\`))
    .concat([document.getElementById('sv2-sb-btn')])
    .filter(Boolean);

  const ovSeed = document.querySelector('[data-slate-v2-ov-embed]');
  let overviewCard = ovSeed;
  while (overviewCard && overviewCard.parentElement && overviewCard.parentElement.getBoundingClientRect().width < window.innerWidth * 0.4) {
    overviewCard = overviewCard.parentElement;
  }

  const composer = [...document.querySelectorAll('.surface-composer-card')].find(isVis) || null;
  const mascotStage = document.querySelector('.sv2-mascot-stage');
  const mascotCanvases = mascotStage ? [...mascotStage.querySelectorAll('canvas.sv2-mascot-sprite')].filter(isVis) : [];
  const modelTrigger = [...document.querySelectorAll('[data-testid="model-selector-trigger"]')].find(isVis) || null;
  const plusBtn = [...document.querySelectorAll('[data-testid="add-context-button"]')].find(isVis) || null;
  const ctxRing = [...document.querySelectorAll('.sv2-ctx-ring')].find(isVis) || null;

  let composerRect = null;
  if (composer) {
    const r = composer.getBoundingClientRect();
    const top = Math.max(0, r.top - (mascotCanvases.length ? 86 : 16));
    const left = Math.max(0, r.left - 16);
    const right = Math.min(window.innerWidth, r.right + 16);
    const bottom = Math.min(window.innerHeight, r.bottom + 14);
    composerRect = { x: left, y: top, w: right - left, h: bottom - top };
  }

  const composerControlsRect = unionRect([modelTrigger, ctxRing].filter(Boolean), 10);

  const stepPlans = [...document.querySelectorAll('[data-testid="step-plan"]')].filter((el) => {
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  });
  const activeStepPlan = stepPlans.find((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 10 && r.height > 10 && r.bottom > 0 && r.top < window.innerHeight;
  }) || stepPlans[stepPlans.length - 1] || null;

  const chatEl = document.querySelector('[data-testid="conversation-view"]') || document.querySelector('main');

  return {
    dpr: window.devicePixelRatio || 1,
    viewport: { w: window.innerWidth, h: window.innerHeight },
    hash: window.__slateV2?.codeHash ?? null,
    theme: document.documentElement.getAttribute('data-slate-v2-theme') || null,
    rects: {
      sidebar: rect(sidebarCol, 0),
      sidebarNavIcons: unionRect(navIcons, 6),
      overview: rect(overviewCard, 8),
      composer: composerRect,
      composerControls: composerControlsRect,
      mascots: unionRect(mascotCanvases, 10),
      chat: rect(chatEl, 0),
      stepPlanInView: activeStepPlan ? rect(activeStepPlan, 8) : null,
    },
    hasStepPlan: Boolean(activeStepPlan),
    stepPlanCount: stepPlans.length,
    targets: {
      modelTrigger: center(modelTrigger),
      plusBtn: center(plusBtn),
      ctxRing: center(ctxRing),
    },
  };
})()`;

async function captureStepPlanFromCdp(cdp, dpr, zoomFactor) {
  const prep = await cdp.eval(`(() => {
    const plans = [...document.querySelectorAll('[data-testid="step-plan"]')].filter((el) => {
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getBoundingClientRect().width > 10;
    });
    const el = plans.find((p) => {
      const r = p.getBoundingClientRect();
      return r.bottom > 40 && r.top < window.innerHeight - 40;
    }) || plans[plans.length - 1];
    if (!el) return null;
    // Remember scrollable ancestor
    let scroller = el.parentElement;
    while (scroller && scroller !== document.body) {
      const cs = getComputedStyle(scroller);
      if (/(auto|scroll)/.test(cs.overflowY) && scroller.scrollHeight > scroller.clientHeight + 2) break;
      scroller = scroller.parentElement;
    }
    const prevScroll = scroller ? scroller.scrollTop : null;
    const r0 = el.getBoundingClientRect();
    const needsScroll = r0.top < 20 || r0.bottom > window.innerHeight - 20;
    if (needsScroll) el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const items = [...el.querySelectorAll('[data-testid="step-plan-item"]')];
    const iconBoxes = items.map((it) => {
      const ico = it.querySelector('.size-4') || it.firstElementChild;
      if (!ico) return null;
      const ir = ico.getBoundingClientRect();
      const cs = getComputedStyle(ico);
      return {
        status: it.getAttribute('data-step-status') || '',
        w: Number(ir.width.toFixed(2)),
        h: Number(ir.height.toFixed(2)),
        bw: cs.borderTopWidth,
        x: ir.left,
        y: ir.top,
      };
    }).filter(Boolean);
    const pad = 8;
    const box = {
      x: Math.max(0, r.left - pad),
      y: Math.max(0, r.top - pad),
      w: Math.min(window.innerWidth - Math.max(0, r.left - pad), r.width + pad * 2),
      h: Math.min(window.innerHeight - Math.max(0, r.top - pad), r.height + pad * 2),
    };
    let iconStrip = null;
    if (iconBoxes.length) {
      const ix0 = Math.max(0, Math.min(...iconBoxes.map((b) => b.x)) - 8);
      const iy0 = Math.max(0, Math.min(...iconBoxes.map((b) => b.y)) - 8);
      const ix1 = Math.min(window.innerWidth, Math.max(...iconBoxes.map((b) => b.x + b.w)) + 28);
      const iy1 = Math.min(window.innerHeight, Math.max(...iconBoxes.map((b) => b.y + b.h)) + 8);
      iconStrip = { x: ix0, y: iy0, w: ix1 - ix0, h: iy1 - iy0 };
    }
    window.__sv2VisRestore = needsScroll && scroller ? { scroller, prevScroll } : null;
    return { box, iconStrip, iconBoxes, itemCount: items.length };
  })()`);

  if (!prep) return null;
  await sleep(80);
  const fullBuf = await cdp.screenshotBuffer();
  await cdp.eval(`(() => {
    const r = window.__sv2VisRestore;
    if (r && r.scroller) r.scroller.scrollTop = r.prevScroll;
    delete window.__sv2VisRestore;
  })()`);

  const fullImg = decodePng(fullBuf);
  const phys = (r) => ({ x: r.x * dpr, y: r.y * dpr, w: r.w * dpr, h: r.h * dpr });
  const pb = phys(prep.box);
  const planImg = cropImg(fullImg, pb.x, pb.y, pb.w, pb.h);
  let iconsZoom = null;
  if (prep.iconStrip) {
    const pi = phys(prep.iconStrip);
    const stripImg = cropImg(fullImg, pi.x, pi.y, pi.w, pi.h);
    iconsZoom = zoomNearest(stripImg, zoomFactor);
  }
  return { planImg, iconsZoom, meta: prep };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.out, { recursive: true });

  const port = discoverCdpPort();
  const targets = await listLiveTargets(port);
  if (!targets.length) throw new Error('No live Antigravity page targets found');

  const chosen = args.target
    ? targets.find((t) => (t.title || '').toLowerCase().includes(args.target.toLowerCase())) ?? targets[0]
    : targets.find((t) => /\bantigravity\b/i.test(t.title || '')) ?? targets[0];

  const suffix = args.tag ? `-${args.tag}` : '';
  const saved = [];
  const sheetPanels = [];

  const savePng = (baseName, imgOrBuf) => {
    const fileName = `${baseName}${suffix}.png`;
    const filePath = path.join(args.out, fileName);
    const buf = Buffer.isBuffer(imgOrBuf) ? imgOrBuf : encodePng(imgOrBuf);
    fs.writeFileSync(filePath, buf);
    const parsed = Buffer.isBuffer(imgOrBuf) ? decodePng(imgOrBuf) : imgOrBuf;
    const entry = { name: baseName, file: filePath, width: parsed.width, height: parsed.height };
    if (args.diffDir) {
      const basePath = path.join(args.diffDir, `${baseName}.png`);
      if (fs.existsSync(basePath)) {
        const baseImg = decodePng(fs.readFileSync(basePath));
        const d = diffImages(baseImg, parsed);
        entry.diffPct = d.changedPct;
        entry.diffPixels = d.changedPixels;
        if (d.changedPixels > 0) {
          const diffPath = path.join(args.out, `diff-${fileName}`);
          fs.writeFileSync(diffPath, encodePng(d.diffImg));
          entry.diffFile = diffPath;
        }
      }
    }
    saved.push(entry);
    return parsed;
  };

  console.log(`=== Slate v2 Live Visual Capture (${chosen.title} @ port ${port}) ===`);
  if (targets.length > 1) {
    console.log(`Open AG windows (${targets.length}): ${targets.map((t) => `"${t.title}"`).join(' | ')}`);
  }

  const cdp = new MiniCdp(chosen.webSocketDebuggerUrl);
  let probe;
  let stepPlanMeta = null;
  try {
    await cdp.connect();
    await cdp.mouseMove(2, 2);
    await sleep(60);
    probe = await cdp.eval(GEOMETRY_PROBE_EXPR);
    const dpr = probe.dpr || 1;
    console.log(`Viewport: ${probe.viewport.w}x${probe.viewport.h} CSS @ DPR=${dpr} (physical ${Math.round(probe.viewport.w * dpr)}x${Math.round(probe.viewport.h * dpr)}) | hash=${probe.hash} | theme=${probe.theme}`);

    const fullBuf = await cdp.screenshotBuffer();
    const fullImg = decodePng(fullBuf);
    const phys = (r) => ({ x: r.x * dpr, y: r.y * dpr, w: r.w * dpr, h: r.h * dpr });

    if (want(args, 'full')) savePng('full', fullBuf);

    if (want(args, 'sidebar') && probe.rects.sidebar) {
      const r = phys(probe.rects.sidebar);
      savePng('sidebar', cropImg(fullImg, r.x, r.y, r.w, r.h));
      if (probe.rects.sidebarNavIcons) {
        const nr = phys(probe.rects.sidebarNavIcons);
        const navZoom = zoomNearest(cropImg(fullImg, nr.x, nr.y, nr.w, nr.h), Math.min(3, args.zoom));
        savePng('sidebar-nav-3x', navZoom);
        sheetPanels.push({ label: 'sidebar-nav', img: navZoom });
      }
    }

    if (want(args, 'overview') && probe.rects.overview) {
      const r = phys(probe.rects.overview);
      savePng('overview', cropImg(fullImg, r.x, r.y, r.w, r.h));
    }

    if (want(args, 'composer') && probe.rects.composer) {
      const r = phys(probe.rects.composer);
      savePng('composer', cropImg(fullImg, r.x, r.y, r.w, r.h));
      if (probe.rects.composerControls) {
        const fr = phys(probe.rects.composerControls);
        const fz = zoomNearest(cropImg(fullImg, fr.x, fr.y, fr.w, fr.h), Math.min(3, args.zoom));
        savePng('composer-controls-3x', fz);
        sheetPanels.push({ label: 'composer-controls', img: fz });
      }
      if (probe.rects.mascots) {
        const mr = phys(probe.rects.mascots);
        const mz = zoomNearest(cropImg(fullImg, mr.x, mr.y, mr.w, mr.h), Math.min(3, args.zoom));
        savePng('mascots-3x', mz);
        sheetPanels.push({ label: 'mascots', img: mz });
      }
    }

    if (want(args, 'chat') && probe.rects.chat) {
      const r = phys(probe.rects.chat);
      savePng('chat', cropImg(fullImg, r.x, r.y, r.w, r.h));
    }

    // Step-plan: capture from current window or scan other open AG windows if absent here
    if (want(args, 'step-plan')) {
      let sp = await captureStepPlanFromCdp(cdp, dpr, args.zoom);
      let spSource = chosen.title;
      if (!sp && targets.length > 1) {
        for (const alt of targets) {
          if (alt.webSocketDebuggerUrl === chosen.webSocketDebuggerUrl) continue;
          const altCdp = new MiniCdp(alt.webSocketDebuggerUrl);
          try {
            await altCdp.connect();
            const altDpr = (await altCdp.eval('window.devicePixelRatio || 1')) || 1;
            const altSp = await captureStepPlanFromCdp(altCdp, altDpr, args.zoom);
            if (altSp) {
              sp = altSp;
              spSource = alt.title;
              break;
            }
          } catch { /* ignore inactive alt */ } finally {
            altCdp.close();
          }
        }
      }
      if (sp) {
        savePng('step-plan', sp.planImg);
        if (sp.iconsZoom) {
          savePng(`step-plan-icons-${args.zoom}x`, sp.iconsZoom);
          sheetPanels.unshift({ label: 'step-plan-icons', img: sp.iconsZoom });
        }
        stepPlanMeta = { source: spSource, items: sp.meta.iconBoxes };
      } else {
        console.log('[INFO] step-plan: no [data-testid="step-plan"] open in any Antigravity window right now');
      }
    }

    // Interactive overlays (open -> real screenshot -> Escape cleanly)
    if (!args.noOverlays && want(args, 'overlays')) {
      if (probe.targets.modelTrigger) {
        await cdp.clickPoint(probe.targets.modelTrigger.x, probe.targets.modelTrigger.y);
        await sleep(220);
        const ovRect = await cdp.eval(`(() => {
          const p = document.querySelector('[data-testid="model-selector-panel"]')?.closest('.agy-overlay[data-open]')
            || [...document.querySelectorAll('.agy-overlay[data-open]')].find((o) => o.querySelector('[data-testid="model-selector-panel"]'));
          if (!p) return null;
          const r = p.getBoundingClientRect();
          const pad = 16;
          return { x: Math.max(0, r.left - pad), y: Math.max(0, r.top - pad), w: Math.min(window.innerWidth - Math.max(0, r.left - pad), r.width + pad * 2), h: Math.min(window.innerHeight - Math.max(0, r.top - pad), r.height + pad * 2) };
        })()`);
        if (ovRect) {
          const ovFull = decodePng(await cdp.screenshotBuffer());
          const pr = phys(ovRect);
          savePng('overlay-model', cropImg(ovFull, pr.x, pr.y, pr.w, pr.h));
        }
        await cdp.pressEscape();
        await sleep(140);
      }

      if (probe.targets.plusBtn) {
        await cdp.clickPoint(probe.targets.plusBtn.x, probe.targets.plusBtn.y);
        await sleep(220);
        const ovRect = await cdp.eval(`(() => {
          const p = [...document.querySelectorAll('.agy-overlay[data-open]')].find((o) => !o.querySelector('[data-testid="model-selector-panel"]'));
          if (!p) return null;
          const r = p.getBoundingClientRect();
          const pad = 16;
          return { x: Math.max(0, r.left - pad), y: Math.max(0, r.top - pad), w: Math.min(window.innerWidth - Math.max(0, r.left - pad), r.width + pad * 2), h: Math.min(window.innerHeight - Math.max(0, r.top - pad), r.height + pad * 2) };
        })()`);
        if (ovRect) {
          const ovFull = decodePng(await cdp.screenshotBuffer());
          const pr = phys(ovRect);
          savePng('overlay-context', cropImg(ovFull, pr.x, pr.y, pr.w, pr.h));
        }
        await cdp.pressEscape();
        await sleep(140);
      }

      if (probe.targets.ctxRing) {
        await cdp.clickPoint(probe.targets.ctxRing.x, probe.targets.ctxRing.y);
        await sleep(220);
        const popRect = await cdp.eval(`(() => {
          const p = document.getElementById('slate-v2-portal')?.shadowRoot?.querySelector('.sl-ctx-popover');
          if (!p) return null;
          const r = p.getBoundingClientRect();
          const pad = 16;
          return { x: Math.max(0, r.left - pad), y: Math.max(0, r.top - pad), w: Math.min(window.innerWidth - Math.max(0, r.left - pad), r.width + pad * 2), h: Math.min(window.innerHeight - Math.max(0, r.top - pad), r.height + pad * 2) };
        })()`);
        if (popRect) {
          const popFull = decodePng(await cdp.screenshotBuffer());
          const pr = phys(popRect);
          savePng('overlay-pulse', cropImg(popFull, pr.x, pr.y, pr.w, pr.h));
        }
        await cdp.pressEscape();
        await sleep(120);
        const stillOpen = await cdp.eval('Boolean(document.getElementById("slate-v2-portal")?.shadowRoot?.querySelector(".sl-ctx-popover"))');
        if (stillOpen) {
          await cdp.clickPoint(probe.targets.ctxRing.x, probe.targets.ctxRing.y);
          await sleep(100);
        }
      }
    }

    if (sheetPanels.length > 0) {
      const sheet = composeSheet(sheetPanels);
      if (sheet) savePng('audit-sheet', sheet);
    }
  } finally {
    cdp.close();
  }

  for (const s of saved) {
    const diffStr = s.diffPct !== undefined ? ` | diff=${s.diffPct}% (${s.diffPixels}px)` : '';
    console.log(`[CAPTURED] ${s.name.padEnd(22)} ${String(s.width).padStart(4)}x${String(s.height).padEnd(4)} -> ${s.file}${diffStr}`);
  }
  if (stepPlanMeta) {
    console.log(`[STEP-PLAN] from "${stepPlanMeta.source}": ${JSON.stringify(stepPlanMeta.items)}`);
  }
  console.log(`Captured ${saved.length} live visual artifact(s) in ${args.out}`);
}

main().catch((err) => {
  console.error(`[visual:live] FATAL: ${err?.stack || err}`);
  process.exit(1);
});
