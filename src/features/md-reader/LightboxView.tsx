import { useEffect, useRef, useState } from 'preact/hooks';
import type { RuntimeContext } from '../../core/module';
import { t } from '../../shared/i18n';
import { clamp } from '../../shared/math';
import { Button, IconButton } from '../../ui/kit';
import { sanitizeMarkdownUrl } from './parser';

export interface LightboxItem {
  path: string;
  name: string;
  alt: string;
  caption?: string;
  directUrl?: string;
}

export interface LightboxOpenData {
  items: ReadonlyArray<LightboxItem>;
  index: number;
  readImage?: (path: string) => Promise<string | null>;
  pinImages?: (paths: ReadonlyArray<string>) => void;
  isTrustedUrl?: (url: string) => boolean;
  bypassClick?: (path: string) => void;
  onReturn?: () => void;
}

export interface LightboxViewProps {
  ctx: RuntimeContext;
  data: LightboxOpenData;
  onClose: () => void;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;
const PRELOAD_RADIUS = 2;
const THUMB_PITCH_PX = 52;
const MAX_SCROLL_THUMBS = 16;

function isSafeDisplayUrl(url: string | undefined, isTrusted?: (u: string) => boolean): url is string {
  if (!url) return false;
  if (isTrusted?.(url)) return true;
  const safe = sanitizeMarkdownUrl(url, true);
  return Boolean(safe && (/^https?:\/\//i.test(safe) || safe.startsWith('data:image/')));
}

export function LightboxView({ ctx, data, onClose }: LightboxViewProps) {
  const lang = ctx.getLanguage();
  const items = data.items;
  const [index, setIndex] = useState<number>(() => clamp(data.index, 0, Math.max(0, items.length - 1)));
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [thumbRange, setThumbRange] = useState<{ start: number; end: number } | null>(null);
  const [reloadTick, setReloadTick] = useState<number>(0);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [pixelated, setPixelated] = useState<boolean>(false);
  const [dragging, setDragging] = useState<boolean>(false);

  const imgRef = useRef<HTMLImageElement>(null);
  const loadedPathsRef = useRef<Set<string>>(new Set());
  const inFlightRef = useRef<Set<string>>(new Set());
  const failedActiveRef = useRef<Set<string>>(new Set());
  const urlsRef = useRef<Record<string, string>>({});
  urlsRef.current = urls;
  const dragRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
    moved: boolean;
  } | null>(null);

  const current = items[index] ?? items[0];

  const handleClose = (): void => {
    if (data.onReturn) {
      data.onReturn();
    } else {
      data.pinImages?.([]);
      onClose();
    }
  };

  useEffect(() => {
    loadedPathsRef.current.clear();
    inFlightRef.current.clear();
    failedActiveRef.current.clear();
    setUrls({});
    setThumbRange(null);
    setIndex(clamp(data.index, 0, Math.max(0, items.length - 1)));
  }, [data.index, items]);

  useEffect(() => {
    failedActiveRef.current.clear();
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDims(null);
    setPixelated(false);
  }, [index, current?.path, current?.directUrl]);

  useEffect(() => {
    let cancelled = false;
    const readImg = data.readImage;
    if (!readImg || items.length === 0) return;

    const targetIndices: number[] = [index];
    for (let offset = 1; offset <= PRELOAD_RADIUS; offset += 1) {
      if (index - offset >= 0) targetIndices.push(index - offset);
      if (index + offset < items.length) targetIndices.push(index + offset);
    }
    if (thumbRange) {
      for (let idx = thumbRange.start; idx <= thumbRange.end; idx += 1) {
        if (idx >= 0 && idx < items.length && !targetIndices.includes(idx)) {
          targetIndices.push(idx);
        }
      }
    }

    const pinnedPaths: string[] = [];
    for (const idx of targetIndices) {
      const p = items[idx]?.path;
      if (p && !pinnedPaths.includes(p)) pinnedPaths.push(p);
    }
    data.pinImages?.(pinnedPaths);

    const loadForItem = (item: LightboxItem | undefined): void => {
      if (!item || !item.path) return;
      const existing = urlsRef.current[item.path];
      if (!existing || !isSafeDisplayUrl(existing, data.isTrustedUrl)) {
        loadedPathsRef.current.delete(item.path);
      }
      if (loadedPathsRef.current.has(item.path) || inFlightRef.current.has(item.path)) return;
      inFlightRef.current.add(item.path);
      void readImg(item.path)
        .then((loaded) => {
          inFlightRef.current.delete(item.path);
          if (cancelled) {
            loadedPathsRef.current.delete(item.path);
            return;
          }
          if (loaded && isSafeDisplayUrl(loaded, data.isTrustedUrl)) {
            loadedPathsRef.current.add(item.path);
            setUrls((prev) => (prev[item.path] === loaded ? prev : { ...prev, [item.path]: loaded }));
          } else {
            loadedPathsRef.current.delete(item.path);
          }
        })
        .catch(() => {
          inFlightRef.current.delete(item.path);
          loadedPathsRef.current.delete(item.path);
        });
    };

    for (const idx of targetIndices) {
      loadForItem(items[idx]);
    }
    return () => {
      cancelled = true;
    };
  }, [index, items, thumbRange, reloadTick, data.readImage, data.pinImages, data.isTrustedUrl]);

  useEffect(() => {
    if (!current?.path) return;
    const candidate = urls[current.path];
    if (candidate && !isSafeDisplayUrl(candidate, data.isTrustedUrl)) {
      loadedPathsRef.current.delete(current.path);
      setUrls((prev) => {
        if (!(current.path in prev)) return prev;
        const next = { ...prev };
        delete next[current.path];
        return next;
      });
      setReloadTick((n) => n + 1);
    }
  }, [current?.path, urls, data.isTrustedUrl]);

  useEffect(() => {
    ctx.portal.setEscapeGuard(() => {
      if (data.onReturn) {
        data.onReturn();
        return true;
      }
      return false;
    });
    return () => {
      ctx.portal.setEscapeGuard(null);
    };
  }, [ctx, data]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'ArrowLeft' && items.length > 1) {
        event.preventDefault();
        setIndex((prev) => (prev - 1 + items.length) % items.length);
      } else if (event.key === 'ArrowRight' && items.length > 1) {
        event.preventDefault();
        setIndex((prev) => (prev + 1) % items.length);
      } else if (event.key === '0') {
        event.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        setZoom((z) => clamp(Number((z * 1.25).toFixed(3)), MIN_ZOOM, MAX_ZOOM));
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        setZoom((z) => clamp(Number((z / 1.25).toFixed(3)), MIN_ZOOM, MAX_ZOOM));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [items.length]);

  if (!current) return null;

  const rawUrl = (current.path ? urls[current.path] : undefined) ?? current.directUrl;
  const activeSrc = isSafeDisplayUrl(rawUrl, data.isTrustedUrl) ? rawUrl : undefined;
  const isAtFit = zoom === 1 && pan.x === 0 && pan.y === 0;
  const metaParts: string[] = [];
  if (dims) metaParts.push(`${dims.w}×${dims.h}`);
  metaParts.push(`${Math.round(zoom * 100)}%`);
  if (items.length > 1) metaParts.push(`${index + 1}/${items.length}`);

  const evictStalePath = (path: string): void => {
    if (!path) return;
    loadedPathsRef.current.delete(path);
    if (failedActiveRef.current.has(path)) return;
    failedActiveRef.current.add(path);
    setUrls((prev) => {
      if (!(path in prev)) return prev;
      const next = { ...prev };
      delete next[path];
      return next;
    });
    setReloadTick((n) => n + 1);
  };

  const toggleFitOrNatural = (): void => {
    if (!isAtFit) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const el = imgRef.current;
    const ratio = dims && el && el.clientWidth > 0 ? clamp(dims.w / el.clientWidth, MIN_ZOOM, MAX_ZOOM) : 2;
    setZoom(Math.abs(ratio - 1) < 0.03 ? 2 : Number(ratio.toFixed(3)));
    setPan({ x: 0, y: 0 });
  };

  const copyCurrent = (): void => {
    const text = current.path || current.directUrl || current.name;
    if (!text || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(text).then(() => {
      ctx.showToast(t(lang, 'menu.copied'), 'success');
    }).catch(() => void 0);
  };

  const captionText = (current.caption ?? current.alt).trim();

  return (
    <div class="sl-lb-backdrop">
      <div class="sl-lb-bar" onPointerDown={(e) => e.stopPropagation()}>
        <span class="sl-lb-name" title={current.path || current.name}>{current.name}</span>
        <span class="sl-lb-meta">{metaParts.join(' · ')}</span>
        <Button
          size="sm"
          variant="ghost"
          pressed={pixelated}
          title="Pixelated rendering"
          onClick={() => setPixelated((p) => !p)}
        >
          Px
        </Button>
        <Button
          size="sm"
          variant="ghost"
          title={t(lang, 'lightbox.reset')}
          onClick={toggleFitOrNatural}
        >
          {isAtFit ? '100%' : 'Fit'}
        </Button>
        <Button size="sm" variant="ghost" title={t(lang, 'menu.copy')} onClick={copyCurrent}>
          {t(lang, 'menu.copy')}
        </Button>
        {current.path && data.bypassClick ? (
          <Button
            size="sm"
            variant="ghost"
            title={t(lang, 'reader.openExternal')}
            onClick={() => data.bypassClick?.(current.path)}
          >
            Open Side
          </Button>
        ) : null}
        <IconButton label={t(lang, 'lightbox.close')} onClick={handleClose}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          </svg>
        </IconButton>
      </div>

      <div
        class="sl-lb-stage"
        data-dragging={dragging ? '1' : undefined}
        onWheel={(event) => {
          event.preventDefault();
          const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
          setZoom((prev) => clamp(Number((prev * factor).toFixed(3)), MIN_ZOOM, MAX_ZOOM));
        }}
        onDblClick={() => {
          if (zoom === 1 && pan.x === 0 && pan.y === 0) {
            setZoom(2);
          } else {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          dragRef.current = {
            id: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            baseX: pan.x,
            baseY: pan.y,
            moved: false,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const st = dragRef.current;
          if (!st || st.id !== event.pointerId) return;
          const dx = event.clientX - st.startX;
          const dy = event.clientY - st.startY;
          if (!st.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
          st.moved = true;
          setDragging(true);
          setPan({ x: Math.round(st.baseX + dx), y: Math.round(st.baseY + dy) });
        }}
        onPointerUp={(event) => {
          const st = dragRef.current;
          dragRef.current = null;
          setDragging(false);
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          if (st && !st.moved && event.target === event.currentTarget) {
            handleClose();
          }
        }}
        onPointerCancel={() => {
          dragRef.current = null;
          setDragging(false);
        }}
      >
        {items.length > 1 ? (
          <button
            type="button"
            class="sl-lb-nav"
            data-dir="prev"
            aria-label={t(lang, 'lightbox.prev')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setIndex((prev) => (prev - 1 + items.length) % items.length)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        ) : null}

        {activeSrc ? (
          <img
            ref={imgRef}
            class="sl-lb-img"
            src={activeSrc}
            alt={current.alt || current.name}
            data-pixelated={pixelated ? '1' : undefined}
            style={{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` }}
            onLoad={(event) => {
              const nw = event.currentTarget.naturalWidth;
              const nh = event.currentTarget.naturalHeight;
              if (nw > 0 && nh > 0) {
                setDims({ w: nw, h: nh });
                if (nw <= 256 && nh <= 256) setPixelated(true);
              }
            }}
            onError={() => {
              if (current.path) evictStalePath(current.path);
            }}
          />
        ) : null}

        {items.length > 1 ? (
          <button
            type="button"
            class="sl-lb-nav"
            data-dir="next"
            aria-label={t(lang, 'lightbox.next')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setIndex((prev) => (prev + 1) % items.length)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        ) : null}
      </div>

      {captionText ? <div class="sl-lb-caption">{captionText}</div> : null}

      {items.length > 1 ? (
        <div
          class="sl-lb-thumbs"
          onPointerDown={(e) => e.stopPropagation()}
          onScroll={(event) => {
            const el = event.currentTarget;
            const maxIdx = Math.max(0, items.length - 1);
            const start = clamp(Math.floor(el.scrollLeft / THUMB_PITCH_PX) - 1, 0, maxIdx);
            const count = Math.min(MAX_SCROLL_THUMBS, Math.ceil(el.clientWidth / THUMB_PITCH_PX) + 2);
            const end = clamp(start + count - 1, start, maxIdx);
            setThumbRange((prev) => (prev && prev.start === start && prev.end === end ? prev : { start, end }));
          }}
        >
          {items.map((item, idx) => {
            const thumbCandidate = (item.path ? urls[item.path] : undefined) ?? item.directUrl;
            const thumbSrc = isSafeDisplayUrl(thumbCandidate, data.isTrustedUrl) ? thumbCandidate : undefined;
            return (
              <button
                key={`${item.path || item.name}_${idx}`}
                type="button"
                class="sl-lb-thumb"
                title={item.name}
                data-active={idx === index ? '1' : undefined}
                onClick={() => setIndex(idx)}
              >
                {thumbSrc ? (
                  <img
                    src={thumbSrc}
                    alt={item.alt || item.name}
                    onError={() => {
                      if (item.path) loadedPathsRef.current.delete(item.path);
                    }}
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
