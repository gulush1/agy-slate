import { createElement } from 'preact';
import { HOST_SEL } from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import { t } from '../../shared/i18n';
import { PORTAL_ID } from '../../shared/protocol';
import { LightboxView, type LightboxItem, type LightboxOpenData } from './LightboxView';
import { MdReaderView, type MdDocRecord, type MdReaderOpenData } from './MdReaderView';

export { TOKEN_CLASS_MAP, tokenizeCode } from './highlight';
export type { HighlightToken, HighlightTokenType } from './highlight';
export { parseAtxHeading, parseMarkdown, resolveLocalTargetPath, sanitizeMarkdownUrl } from './parser';
export type { MdAlertKind, MdBlock, MdDocument, MdInline, MdListItem, MdTableAlign } from './parser';

const MAX_TEXT_CACHE = 32;
const MAX_IMAGE_CACHE = 96;
const MAX_PINNED_IMAGES = 128;
const MAX_FIBER_HOPS = 12;
const MAX_SIBLING_IMAGES = 64;
const BYPASS_WINDOW_MS = 650;

const TRIGGER_SEL = 'a[href^="file://"], button.inline-pill, [data-testid="artifact-card"]';
const MSG_CONTAINER_SEL = `${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}`;
const MD_EXT_RE = /\.(?:md|markdown|txt)$/i;
const IMG_EXT_RE = /\.(?:png|jpe?g|webp|gif|bmp|svg)$/i;
const SAFE_RASTER_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/bmp',
]);
const PATH_PROP_KEYS = [
  'filePath',
  'path',
  'fullPath',
  'artifactPath',
  'targetPath',
  'uri',
  'fileUri',
  'href',
] as const;
const NESTED_OBJ_KEYS = ['artifact', 'file', 'item', 'entry', 'data', 'resource'] as const;

interface ShallowFiber {
  return?: ShallowFiber | null;
  memoizedProps?: Record<string, unknown> | null;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function normalizeLocalFilePath(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) return null;
  let candidate = trimmed;

  if (/^file:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'file:' || parsed.hostname !== '') return null;
      let decoded = decodeURIComponent(parsed.pathname);
      if (/^\/[a-zA-Z]:[\\/]/.test(decoded)) decoded = decoded.slice(1);
      candidate = decoded;
    } catch {
      return null;
    }
  } else {
    const hashIdx = candidate.indexOf('#');
    if (hashIdx !== -1) candidate = candidate.slice(0, hashIdx);
    const qIdx = candidate.indexOf('?');
    if (qIdx !== -1) candidate = candidate.slice(0, qIdx);
  }

  candidate = candidate.replaceAll('\\', '/').trim();
  candidate = candidate.replace(/(:\d+(?:[:-]\d+)?)$/, '');
  if (/^[a-zA-Z]:\//.test(candidate)) {
    return candidate.indexOf(':', 2) === -1 ? candidate : null;
  }
  if (candidate.startsWith('/') && !candidate.startsWith('//')) {
    return candidate;
  }
  return null;
}

function classifyPath(filePath: string): 'md' | 'img' | null {
  if (MD_EXT_RE.test(filePath)) return 'md';
  if (IMG_EXT_RE.test(filePath)) return 'img';
  return null;
}

function extractPathFromRecord(rec: Record<string, unknown>): string | null {
  for (const key of PATH_PROP_KEYS) {
    const val = rec[key];
    if (typeof val === 'string') {
      const norm = normalizeLocalFilePath(val);
      if (norm && classifyPath(norm)) return norm;
    }
  }
  return null;
}

function extractPathFromFiber(el: Element): string | null {
  const rec = el as unknown as Record<string, unknown>;
  const fiberKey = Object.keys(rec).find(
    (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactProps$'),
  );
  if (!fiberKey || !isRecord(rec[fiberKey])) return null;
  const raw = rec[fiberKey];
  if (!('return' in raw) && !('memoizedProps' in raw)) {
    return extractPathFromRecord(raw);
  }
  let cur: ShallowFiber | null = raw as ShallowFiber;
  for (let hop = 0; cur && hop < MAX_FIBER_HOPS; hop += 1) {
    const props = cur.memoizedProps;
    if (isRecord(props)) {
      const direct = extractPathFromRecord(props);
      if (direct) return direct;
      for (const nestedKey of NESTED_OBJ_KEYS) {
        const nested = props[nestedKey];
        if (isRecord(nested)) {
          const hit = extractPathFromRecord(nested);
          if (hit) return hit;
        }
      }
    }
    cur = cur.return ?? null;
  }
  return null;
}

function extractLocalPathFromElement(trigger: HTMLElement): string | null {
  const attrNames = ['href', 'data-path', 'data-file-path', 'data-uri', 'data-href', 'title', 'aria-label'];
  for (const attr of attrNames) {
    const val = trigger.getAttribute(attr);
    if (val) {
      const norm = normalizeLocalFilePath(val);
      if (norm && classifyPath(norm)) return norm;
    }
  }
  const innerLink = trigger.tagName === 'A' ? null : trigger.querySelector<HTMLAnchorElement>('a[href^="file://"]');
  if (innerLink) {
    const norm = normalizeLocalFilePath(innerLink.getAttribute('href') ?? '');
    if (norm && classifyPath(norm)) return norm;
  }
  const text = (trigger.textContent ?? '').trim();
  if (text && text.length <= 512) {
    const norm = normalizeLocalFilePath(text);
    if (norm && classifyPath(norm)) return norm;
  }
  return extractPathFromFiber(trigger);
}

function decodeHtmlEntitiesInAttr(val: string): string {
  return val.replace(/&#(?:x([0-9a-f]+)|(\d+));?/gi, (_, hex: string | undefined, dec: string | undefined) => {
    const code = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec ?? '0', 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

function sanitizeSvgMarkup(rawSvg: string): string | null {
  if (!rawSvg || rawSvg.includes('\0') || !/<svg[\s>]/i.test(rawSvg)) return null;
  let cleaned = rawSvg;
  for (let pass = 0; pass < 4; pass += 1) {
    const prev = cleaned;
    cleaned = cleaned
      .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
      .replace(/<script\b[^>]*\/?>/gi, '')
      .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
      .replace(/<foreignObject\b[^>]*\/?>/gi, '')
      .replace(/<(?:iframe|object|embed|applet|meta)\b[\s\S]*?<\/(?:iframe|object|embed|applet|meta)\s*>/gi, '')
      .replace(/<(?:iframe|object|embed|applet|meta)\b[^>]*\/?>/gi, '')
      .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]*)/gi, '')
      .replace(/javascript\s*:/gi, 'blocked:')
      .replace(/vbscript\s*:/gi, 'blocked:')
      .replace(/data\s*:\s*text\/html/gi, 'blocked:text/plain')
      .replace(
        /((?:xlink:)?href|src|action|formaction|values|from|to)\s*=\s*("[^"]*"|'[^']*')/gi,
        (full, attr: string, quoted: string) => {
          const decoded = decodeHtmlEntitiesInAttr(quoted).replace(/[\x00-\x20]+/g, '');
          if (/(?:javascript|vbscript|data:text\/html)\s*:/i.test(decoded)) {
            const q = quoted[0] ?? '"';
            return `${attr}=${q}#${q}`;
          }
          return full;
        },
      );
    if (cleaned === prev) break;
  }
  return /<svg[\s>]/i.test(cleaned) ? cleaned : null;
}

function svgBase64ToSafeDataUrl(base64: string, trustedSvgSet: Set<string>): string | null {
  if (typeof atob !== 'function' || typeof btoa !== 'function' || typeof TextDecoder !== 'function' || typeof TextEncoder !== 'function') {
    return null;
  }
  try {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const sanitized = sanitizeSvgMarkup(decoded);
    if (!sanitized) return null;
    const encoded = new TextEncoder().encode(sanitized);
    let outBin = '';
    for (let i = 0; i < encoded.length; i += 1) {
      outBin += String.fromCharCode(encoded[i] ?? 0);
    }
    const url = `data:image/svg+xml;base64,${btoa(outBin)}`;
    trustedSvgSet.add(url);
    return url;
  } catch {
    return null;
  }
}

function base64ToDisplayUrl(
  base64: string,
  mime: string,
  filePath: string,
  trustedBlobs: Set<string>,
  trustedSvgs: Set<string>,
): string | null {
  if (mime === 'image/svg+xml' || /\.svg$/i.test(filePath)) {
    return svgBase64ToSafeDataUrl(base64, trustedSvgs);
  }
  if (!SAFE_RASTER_MIMES.has(mime)) return null;
  if (typeof URL === 'function' && typeof URL.createObjectURL === 'function' && typeof atob === 'function') {
    try {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i);
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      trustedBlobs.add(url);
      return url;
    } catch {
      void 0;
    }
  }
  if (/^[A-Za-z0-9+/]+=*$/.test(base64)) {
    return `data:${mime};base64,${base64}`;
  }
  return null;
}

function isMdReaderOpenData(val: unknown): val is MdReaderOpenData {
  return isRecord(val) && typeof val.path === 'string' && typeof val.name === 'string' && typeof val.content === 'string';
}

function isLightboxOpenData(val: unknown): val is LightboxOpenData {
  return isRecord(val) && Array.isArray(val.items) && typeof val.index === 'number';
}

export function createMdReaderModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let listening = false;
  let bypassUntil = 0;
  const textCache = new Map<string, MdDocRecord>();
  const imageCache = new Map<string, string>();
  const pinnedPaths = new Set<string>();
  const trustedBlobUrls = new Set<string>();
  const trustedSvgUrls = new Set<string>();

  const revokeImageUrl = (url: string | undefined): void => {
    if (!url) return;
    trustedSvgUrls.delete(url);
    if (trustedBlobUrls.delete(url) && typeof URL === 'function' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(url);
      } catch {
        void 0;
      }
    }
  };

  const pinImages = (paths: ReadonlyArray<string>): void => {
    pinnedPaths.clear();
    for (const raw of paths) {
      if (!raw) continue;
      const key = normalizeLocalFilePath(raw) ?? raw;
      pinnedPaths.add(key);
      const cached = imageCache.get(key);
      if (cached) {
        imageCache.delete(key);
        imageCache.set(key, cached);
      }
      if (pinnedPaths.size >= MAX_PINNED_IMAGES) break;
    }
  };

  const putTextCache = (key: string, entry: MdDocRecord): void => {
    textCache.delete(key);
    while (textCache.size >= MAX_TEXT_CACHE) {
      const oldest = textCache.keys().next().value;
      if (oldest === undefined) break;
      textCache.delete(oldest);
    }
    textCache.set(key, entry);
  };

  const putImageCache = (key: string, url: string): void => {
    if (imageCache.has(key)) {
      const prev = imageCache.get(key);
      if (prev && prev !== url) revokeImageUrl(prev);
      imageCache.delete(key);
    }
    while (imageCache.size >= MAX_IMAGE_CACHE) {
      let victim: string | undefined;
      for (const candidate of imageCache.keys()) {
        if (!pinnedPaths.has(candidate)) {
          victim = candidate;
          break;
        }
      }
      if (victim === undefined) {
        if (imageCache.size < MAX_PINNED_IMAGES) break;
        victim = imageCache.keys().next().value;
      }
      if (victim === undefined) break;
      const oldUrl = imageCache.get(victim);
      imageCache.delete(victim);
      revokeImageUrl(oldUrl);
    }
    imageCache.set(key, url);
  };

  const triggerBypassClick = (el: HTMLElement | undefined): void => {
    if (!el || !el.isConnected) return;
    ctx?.portal.close();
    bypassUntil = Date.now() + BYPASS_WINDOW_MS;
    el.click();
  };

  const readDocWithStatus = async (
    rawPath: string,
  ): Promise<{ doc: MdDocRecord | null; status?: number; error?: string }> => {
    if (!ctx) return { doc: null, status: 499 };
    const key = normalizeLocalFilePath(rawPath) ?? rawPath;
    const cached = textCache.get(key);
    if (cached) {
      textCache.delete(key);
      textCache.set(key, cached);
      return { doc: cached };
    }
    const res = await ctx.bridge.readLocalFile({ path: key, encoding: 'utf8' });
    if (!res.ok || !res.data) {
      return { doc: null, status: res.status, error: res.error };
    }
    const entry: MdDocRecord = {
      path: res.data.path,
      name: res.data.name,
      content: res.data.content,
    };
    putTextCache(key, entry);
    if (res.data.path !== key) putTextCache(res.data.path, entry);
    return { doc: entry };
  };

  const readDoc = async (rawPath: string): Promise<MdDocRecord | null> => {
    const out = await readDocWithStatus(rawPath);
    if (!out.doc && ctx) {
      ctx.showToast(out.error || t(ctx.getLanguage(), 'reader.error'), 'warning');
    }
    return out.doc;
  };

  const readImageWithStatus = async (
    rawPath: string,
  ): Promise<{ url: string | null; status?: number; error?: string }> => {
    if (!ctx) return { url: null, status: 499 };
    const key = normalizeLocalFilePath(rawPath) ?? rawPath;
    const cached = imageCache.get(key);
    if (cached) {
      imageCache.delete(key);
      imageCache.set(key, cached);
      return { url: cached };
    }
    const res = await ctx.bridge.readLocalFile({ path: key, encoding: 'base64' });
    if (!res.ok || !res.data) {
      return { url: null, status: res.status, error: res.error };
    }
    const url = base64ToDisplayUrl(res.data.content, res.data.mime, key, trustedBlobUrls, trustedSvgUrls);
    if (!url) return { url: null, status: 415, error: 'Unsupported image format' };
    putImageCache(key, url);
    return { url };
  };

  const readImage = async (rawPath: string): Promise<string | null> => {
    const out = await readImageWithStatus(rawPath);
    return out.url;
  };

  const isTrustedUrl = (url: string): boolean => trustedBlobUrls.has(url) || trustedSvgUrls.has(url);

  const openReaderModal = (doc: MdDocRecord, originTrigger?: HTMLElement): void => {
    if (!ctx) return;
    const payload: MdReaderOpenData = {
      path: doc.path,
      name: doc.name,
      content: doc.content,
      readDoc,
      readImage,
      pinImages,
      isTrustedUrl,
      bypassClick: originTrigger
        ? (targetPath) => {
            if (targetPath === doc.path) triggerBypassClick(originTrigger);
          }
        : undefined,
      openLightbox: (items, index, returnDoc) => {
        const lbPayload: LightboxOpenData = {
          items,
          index,
          readImage,
          pinImages,
          isTrustedUrl,
          onReturn: () => openReaderModal(returnDoc, originTrigger),
        };
        ctx?.portal.open('lightbox', null, lbPayload);
      },
    };
    ctx.portal.open('md-reader', null, payload);
  };

  const onWindowClick = (event: MouseEvent): void => {
    if (!ctx || event.defaultPrevented || event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (Date.now() < bypassUntil) return;
    const cfg = ctx.getConfig();
    if (!cfg.mdReader || cfg.linkTarget !== 'builtin') return;

    const pathNodes = typeof event.composedPath === 'function' ? event.composedPath() : [];
    for (const node of pathNodes) {
      if (node instanceof Element && node.id === PORTAL_ID) return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest(`#${PORTAL_ID}`)) return;

    const trigger = target.closest<HTMLElement>(TRIGGER_SEL);
    if (!trigger) return;
    const filePath = extractLocalPathFromElement(trigger);
    if (!filePath) return;
    const kind = classifyPath(filePath);
    if (!kind) return;

    event.preventDefault();
    event.stopPropagation();

    if (kind === 'md') {
      void readDocWithStatus(filePath).then(({ doc, status, error }) => {
        if (!ctx) return;
        if (doc) {
          openReaderModal(doc, trigger);
        } else if (status === 503 || status === 504 || status === 499) {
          triggerBypassClick(trigger);
        } else {
          ctx.showToast(error || t(ctx.getLanguage(), 'reader.error'), 'warning');
        }
      });
      return;
    }

    const container = trigger.closest<HTMLElement>(MSG_CONTAINER_SEL);
    const items: LightboxItem[] = [];
    const triggerMap = new Map<string, HTMLElement>();
    const pushImgItem = (p: string, el: HTMLElement): void => {
      if (triggerMap.has(p) || items.length >= MAX_SIBLING_IMAGES) return;
      triggerMap.set(p, el);
      const name = p.split('/').pop() || 'image';
      const label = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();
      items.push({ path: p, name, alt: label && label !== p ? label : name });
    };

    if (container) {
      const candidates = container.querySelectorAll<HTMLElement>(TRIGGER_SEL);
      for (let i = 0; i < candidates.length; i += 1) {
        const el = candidates[i];
        if (!el) continue;
        const p = extractLocalPathFromElement(el);
        if (p && classifyPath(p) === 'img') pushImgItem(p, el);
      }
    }
    pushImgItem(filePath, trigger);
    const activeIdx = Math.max(0, items.findIndex((it) => it.path === filePath));

    void readImageWithStatus(filePath).then(({ url, status, error }) => {
      if (!ctx) return;
      if (url) {
        const lbPayload: LightboxOpenData = {
          items,
          index: activeIdx,
          readImage,
          pinImages,
          isTrustedUrl,
          bypassClick: (targetPath) => triggerBypassClick(triggerMap.get(targetPath)),
        };
        ctx.portal.open('lightbox', null, lbPayload);
      } else if (status === 503 || status === 504 || status === 499) {
        triggerBypassClick(trigger);
      } else {
        ctx.showToast(error || t(ctx.getLanguage(), 'reader.error'), 'warning');
      }
    });
  };

  return {
    id: 'md-reader',
    isEnabled: (config) => config.mdReader,
    mount(runtimeCtx) {
      ctx = runtimeCtx;
      ctx.portal.registerView('md-reader', ({ onClose, data }) =>
        isMdReaderOpenData(data)
          ? createElement(MdReaderView, { ctx: runtimeCtx, data, onClose })
          : null,
      );
      ctx.portal.registerView('lightbox', ({ onClose, data }) =>
        isLightboxOpenData(data)
          ? createElement(LightboxView, { ctx: runtimeCtx, data, onClose })
          : null,
      );
      if (!listening) {
        window.addEventListener('click', onWindowClick, true);
        listening = true;
      }
    },
    destroy() {
      if (listening) {
        window.removeEventListener('click', onWindowClick, true);
        listening = false;
      }
      if (ctx) {
        ctx.portal.unregisterView('md-reader');
        ctx.portal.unregisterView('lightbox');
      }
      for (const url of Array.from(trustedBlobUrls)) {
        revokeImageUrl(url);
      }
      trustedBlobUrls.clear();
      trustedSvgUrls.clear();
      pinnedPaths.clear();
      imageCache.clear();
      textCache.clear();
      bypassUntil = 0;
      ctx = null;
    },
  };
}
