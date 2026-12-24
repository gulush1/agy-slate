import { Fragment, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { RuntimeContext } from '../../core/module';
import { t } from '../../shared/i18n';
import { clamp } from '../../shared/math';
import { Button, IconButton, Segmented } from '../../ui/kit';
import type { SegmentedOption } from '../../ui/kit';
import { TOKEN_CLASS_MAP, tokenizeCode } from './highlight';
import type { LightboxItem } from './LightboxView';
import {
  inlinesToPlainText,
  parseMarkdown,
  resolveLocalTargetPath,
  sanitizeMarkdownUrl,
  type MdAlertKind,
  type MdBlock,
  type MdInline,
} from './parser';

export interface MdDocRecord {
  path: string;
  name: string;
  content: string;
}

export interface MdReaderOpenData {
  path: string;
  name: string;
  content: string;
  readDoc?: (path: string) => Promise<MdDocRecord | null>;
  readImage?: (path: string) => Promise<string | null>;
  pinImages?: (paths: ReadonlyArray<string>) => void;
  isTrustedUrl?: (url: string) => boolean;
  openLightbox?: (items: ReadonlyArray<LightboxItem>, index: number, currentDoc: MdDocRecord) => void;
  bypassClick?: (path: string) => void;
}

export interface MdReaderViewProps {
  ctx: RuntimeContext;
  data: MdReaderOpenData;
  onClose: () => void;
}

type TypoWidth = 'narrow' | 'default' | 'wide';
type TypoSize = 'sm' | 'md' | 'lg';
type TypoFont = 'sans' | 'serif' | 'mono';
type CarouselMode = 'slides' | 'grid';

const MAX_FIND_HITS = 300;
const SOURCE_LINE_STEP = 2000;

function isSafeReaderImgUrl(url: string | undefined, isTrusted?: (u: string) => boolean): url is string {
  if (!url) return false;
  if (isTrusted?.(url)) return true;
  const safe = sanitizeMarkdownUrl(url, true);
  return Boolean(safe && (/^https?:\/\//i.test(safe) || safe.startsWith('data:image/')));
}
const WIDTH_OPTS: ReadonlyArray<SegmentedOption<TypoWidth>> = [
  { value: 'narrow', label: 'Narrow' },
  { value: 'default', label: 'Default' },
  { value: 'wide', label: 'Wide' },
];
const SIZE_OPTS: ReadonlyArray<SegmentedOption<TypoSize>> = [
  { value: 'sm', label: 'S' },
  { value: 'md', label: 'M' },
  { value: 'lg', label: 'L' },
];
const FONT_OPTS: ReadonlyArray<SegmentedOption<TypoFont>> = [
  { value: 'sans', label: 'Sans' },
  { value: 'serif', label: 'Serif' },
  { value: 'mono', label: 'Mono' },
];
const CAROUSEL_OPTS: ReadonlyArray<SegmentedOption<CarouselMode>> = [
  { value: 'slides', label: 'Slides' },
  { value: 'grid', label: 'Grid' },
];
const ALERT_LABELS: Readonly<Record<MdAlertKind, string>> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
};

function collectDocImages(blocks: ReadonlyArray<MdBlock>, baseFilePath: string, out: LightboxItem[]): void {
  const walkInlines = (inlines: ReadonlyArray<MdInline>): void => {
    for (const node of inlines) {
      if (node.type === 'image') {
        const local = resolveLocalTargetPath(baseFilePath, node.src);
        const filePath = local?.filePath ?? '';
        const rawName = (filePath || node.src).split(/[\\/]/).pop() ?? 'image';
        out.push({
          path: filePath,
          name: rawName || 'image',
          alt: node.alt,
          caption: node.title ?? node.alt,
          directUrl: filePath ? undefined : node.src,
        });
      } else if (node.type === 'link' || node.type === 'strong' || node.type === 'em' || node.type === 'del') {
        walkInlines(node.children);
      }
    }
  };
  for (const b of blocks) {
    if (b.type === 'heading' || b.type === 'paragraph') walkInlines(b.inlines);
    else if (b.type === 'blockquote' || b.type === 'alert') collectDocImages(b.blocks, baseFilePath, out);
    else if (b.type === 'details') {
      walkInlines(b.summary);
      collectDocImages(b.blocks, baseFilePath, out);
    } else if (b.type === 'list') {
      for (const it of b.items) collectDocImages(it.children, baseFilePath, out);
    } else if (b.type === 'table') {
      for (const h of b.headers) walkInlines(h);
      for (const r of b.rows) for (const c of r) walkInlines(c);
    } else if (b.type === 'carousel') {
      for (const s of b.slides) collectDocImages(s, baseFilePath, out);
    }
  }
}

function markText(
  text: string,
  needle: string,
  activeHit: number,
  counter: { count: number },
): ComponentChildren {
  if (!needle || !text || counter.count >= MAX_FIND_HITS) return text;
  const lower = text.toLowerCase();
  let idx = lower.indexOf(needle);
  if (idx === -1) return text;
  const parts: ComponentChildren[] = [];
  let pos = 0;
  while (idx !== -1 && counter.count < MAX_FIND_HITS) {
    if (idx > pos) parts.push(text.slice(pos, idx));
    const hitId = counter.count;
    counter.count += 1;
    parts.push(
      <mark key={hitId} class="sl-md-mark" data-current={hitId === activeHit ? '1' : undefined}>
        {text.slice(idx, idx + needle.length)}
      </mark>,
    );
    pos = idx + needle.length;
    idx = lower.indexOf(needle, pos);
  }
  if (pos < text.length) parts.push(text.slice(pos));
  return parts;
}

export function MdReaderView({ ctx, data, onClose }: MdReaderViewProps) {
  const lang = ctx.getLanguage();
  const [history, setHistory] = useState<{ stack: MdDocRecord[]; index: number }>(() => ({
    stack: [{ path: data.path, name: data.name, content: data.content }],
    index: 0,
  }));
  const current = history.stack[history.index] ?? { path: data.path, name: data.name, content: data.content };
  const doc = useMemo(() => parseMarkdown(current.content), [current.content]);
  const docImages = useMemo(() => {
    const list: LightboxItem[] = [];
    collectDocImages(doc.blocks, current.path, list);
    return list;
  }, [doc.blocks, current.path]);

  const [tocOpen, setTocOpen] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth >= 1060 && doc.headings.length >= 3,
  );
  const [activeHeading, setActiveHeading] = useState<string>(() => doc.headings[0]?.id ?? '');
  const [findOpen, setFindOpen] = useState<boolean>(false);
  const [findQuery, setFindQuery] = useState<string>('');
  const [activeHit, setActiveHit] = useState<number>(0);
  const [sourceMode, setSourceMode] = useState<boolean>(false);
  const [sourceLineCap, setSourceLineCap] = useState<number>(SOURCE_LINE_STEP);
  const [typoOpen, setTypoOpen] = useState<boolean>(false);
  const [typoWidth, setTypoWidth] = useState<TypoWidth>('default');
  const [typoSize, setTypoSize] = useState<TypoSize>('md');
  const [typoFont, setTypoFont] = useState<TypoFont>('sans');
  const [fullScreen, setFullScreen] = useState<boolean>(false);
  const [wrappedMap, setWrappedMap] = useState<Record<string, boolean>>({});
  const [carouselMap, setCarouselMap] = useState<Record<string, { idx: number; mode: CarouselMode }>>({});
  const [imgUrls, setImgUrls] = useState<Record<string, string>>({});
  const [imgRetryTick, setImgRetryTick] = useState<number>(0);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const headingElsRef = useRef<Map<string, HTMLElement>>(new Map());
  const requestedImgsRef = useRef<Set<string>>(new Set());
  const failedImgsRef = useRef<Set<string>>(new Set());
  const lastImgDocPathRef = useRef<string>('');
  const imgUrlsRef = useRef<Record<string, string>>({});
  imgUrlsRef.current = imgUrls;
  const stateRef = useRef({ findOpen, typoOpen, canBack: false, canFwd: false });
  stateRef.current = {
    findOpen,
    typoOpen,
    canBack: history.index > 0,
    canFwd: history.index < history.stack.length - 1,
  };

  useEffect(() => {
    setHistory({ stack: [{ path: data.path, name: data.name, content: data.content }], index: 0 });
  }, [data.path, data.name, data.content]);

  useEffect(() => {
    headingElsRef.current.clear();
    requestedImgsRef.current.clear();
    failedImgsRef.current.clear();
    setSourceLineCap(SOURCE_LINE_STEP);
    setActiveHeading(doc.headings[0]?.id ?? '');
    setWrappedMap({});
    setCarouselMap({});
    if (doc.headings.length === 0) setTocOpen(false);
    else if (typeof window !== 'undefined' && window.innerWidth >= 1060 && doc.headings.length >= 3) setTocOpen(true);
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
    if (progressRef.current) progressRef.current.style.transform = 'scaleX(0)';
  }, [current.path, doc.headings]);

  useEffect(() => {
    let cancelled = false;
    if (lastImgDocPathRef.current !== current.path) {
      lastImgDocPathRef.current = current.path;
      requestedImgsRef.current.clear();
      failedImgsRef.current.clear();
    }
    const docPaths = docImages.map((it) => it.path).filter(Boolean);
    data.pinImages?.(docPaths);
    const readImg = data.readImage;
    if (!readImg) return;
    for (const item of docImages) {
      if (!item.path) continue;
      const existing = imgUrlsRef.current[item.path];
      if (!existing || !isSafeReaderImgUrl(existing, data.isTrustedUrl)) {
        if (!failedImgsRef.current.has(item.path)) {
          requestedImgsRef.current.delete(item.path);
        }
      }
      if (requestedImgsRef.current.has(item.path)) continue;
      requestedImgsRef.current.add(item.path);
      void readImg(item.path)
        .then((url) => {
          if (cancelled) {
            requestedImgsRef.current.delete(item.path);
            return;
          }
          if (url && isSafeReaderImgUrl(url, data.isTrustedUrl)) {
            setImgUrls((prev) => (prev[item.path] === url ? prev : { ...prev, [item.path]: url }));
          } else {
            failedImgsRef.current.add(item.path);
            requestedImgsRef.current.delete(item.path);
          }
        })
        .catch(() => {
          failedImgsRef.current.add(item.path);
          requestedImgsRef.current.delete(item.path);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [current.path, docImages, imgRetryTick, data.readImage, data.pinImages, data.isTrustedUrl]);

  useEffect(() => {
    ctx.portal.setEscapeGuard(() => {
      if (stateRef.current.findOpen) {
        setFindOpen(false);
        return true;
      }
      if (stateRef.current.typoOpen) {
        setTypoOpen(false);
        return true;
      }
      return false;
    });
    return () => {
      ctx.portal.setEscapeGuard(null);
    };
  }, [ctx]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      const editable = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
        setTimeout(() => findInputRef.current?.focus(), 0);
      } else if (!editable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '/') {
        e.preventDefault();
        setFindOpen(true);
        setTimeout(() => findInputRef.current?.focus(), 0);
      } else if (e.altKey && e.key === 'ArrowLeft' && stateRef.current.canBack) {
        e.preventDefault();
        setHistory((h) => ({ ...h, index: Math.max(0, h.index - 1) }));
      } else if (e.altKey && e.key === 'ArrowRight' && stateRef.current.canFwd) {
        e.preventDefault();
        setHistory((h) => ({ ...h, index: Math.min(h.stack.length - 1, h.index + 1) }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onScroll = (): void => {
      const max = el.scrollHeight - el.clientHeight;
      const ratio = max > 0 ? clamp(el.scrollTop / max, 0, 1) : 0;
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
      if (doc.headings.length > 0) {
        const threshold = el.scrollTop + 56;
        let currentId = doc.headings[0]?.id ?? '';
        for (const h of doc.headings) {
          const node = headingElsRef.current.get(h.id);
          if (node && node.offsetTop - el.offsetTop <= threshold) currentId = h.id;
        }
        setActiveHeading((prev) => (prev === currentId ? prev : currentId));
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [doc.headings]);

  const copyText = (value: string, msg: string): void => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(value).then(() => ctx.showToast(msg, 'success')).catch(() => void 0);
  };

  const scrollToHeading = (id: string): void => {
    const node = headingElsRef.current.get(id);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveHeading(id);
    }
  };

  const handleLinkClick = (event: MouseEvent, href: string): void => {
    if (href.startsWith('#')) {
      event.preventDefault();
      scrollToHeading(href.slice(1));
      return;
    }
    const local = resolveLocalTargetPath(current.path, href);
    if (!local || !local.filePath) return;
    event.preventDefault();
    if (/\.(?:md|markdown|txt)$/i.test(local.filePath) && data.readDoc) {
      void data.readDoc(local.filePath).then((loaded) => {
        if (!loaded) return;
        setHistory((h) => {
          const nextStack = h.stack.slice(0, h.index + 1);
          nextStack.push(loaded);
          return { stack: nextStack, index: nextStack.length - 1 };
        });
        if (local.anchor) setTimeout(() => scrollToHeading(local.anchor), 32);
      });
    } else if (/\.(?:png|jpe?g|webp|gif|bmp|svg)$/i.test(local.filePath) && data.openLightbox) {
      const name = local.filePath.split(/[\\/]/).pop() ?? 'image';
      data.openLightbox([{ path: local.filePath, name, alt: name }], 0, current);
    } else {
      data.bypassClick?.(local.filePath);
    }
  };

  const needle = findOpen ? findQuery.trim().toLowerCase() : '';
  const counter = { count: 0 };

  const renderInlines = (inlines: ReadonlyArray<MdInline>, keyPrefix: string): ComponentChildren[] =>
    inlines.map((node, idx) => {
      const k = `${keyPrefix}_${idx}`;
      if (node.type === 'text') return markText(node.text, needle, activeHit, counter);
      if (node.type === 'br') return <br key={k} />;
      if (node.type === 'kbd') return <kbd key={k}>{markText(node.text, needle, activeHit, counter)}</kbd>;
      if (node.type === 'math') return <code key={k}>{markText(node.text, needle, activeHit, counter)}</code>;
      if (node.type === 'code') {
        const sw = node.swatch;
        return (
          <code
            key={k}
            title={sw ? `Copy ${sw}` : undefined}
            onClick={sw ? () => copyText(sw, `${sw} copied`) : undefined}
          >
            {sw ? <span class="sl-md-swatch" style={{ backgroundColor: sw }} /> : null}
            {markText(node.text, needle, activeHit, counter)}
          </code>
        );
      }
      if (node.type === 'strong') return <strong key={k}>{renderInlines(node.children, k)}</strong>;
      if (node.type === 'em') return <em key={k}>{renderInlines(node.children, k)}</em>;
      if (node.type === 'del') return <del key={k}>{renderInlines(node.children, k)}</del>;
      if (node.type === 'link') {
        const isExt = /^https?:\/\//i.test(node.href);
        const safeAnchorHref = isExt || node.href.startsWith('#') ? node.href : '#';
        return (
          <a
            key={k}
            href={safeAnchorHref}
            target={isExt ? '_blank' : undefined}
            rel={isExt ? 'noopener noreferrer' : undefined}
            onClick={(e) => handleLinkClick(e, node.href)}
          >
            {renderInlines(node.children, k)}
          </a>
        );
      }
      const local = resolveLocalTargetPath(current.path, node.src);
      const localPath = local?.filePath ?? '';
      const resolvedUrl = localPath ? imgUrls[localPath] : node.src;
      const safeImg = isSafeReaderImgUrl(resolvedUrl, data.isTrustedUrl) ? resolvedUrl : undefined;
      if (!safeImg) return <span key={k} class="sl-meta">{node.alt || '[image]'}</span>;
      return (
        <img
          key={k}
          src={safeImg}
          alt={node.alt}
          title={node.title}
          onError={() => {
            if (!localPath || failedImgsRef.current.has(localPath)) return;
            failedImgsRef.current.add(localPath);
            requestedImgsRef.current.delete(localPath);
            setImgUrls((prev) => {
              if (!(localPath in prev)) return prev;
              const next = { ...prev };
              delete next[localPath];
              return next;
            });
            setImgRetryTick((n) => n + 1);
          }}
          onClick={() => {
            if (!data.openLightbox) return;
            const hitIdx = docImages.findIndex((it) => (localPath ? it.path === localPath : it.directUrl === node.src));
            const fallback: LightboxItem = { path: localPath, name: node.alt || 'image', alt: node.alt, directUrl: localPath ? undefined : safeImg };
            data.openLightbox(hitIdx >= 0 ? docImages : [fallback], Math.max(0, hitIdx), current);
          }}
        />
      );
    });

  const renderBlocks = (blocks: ReadonlyArray<MdBlock>, prefix: string): ComponentChildren[] =>
    blocks.map((block, idx) => {
      const k = `${prefix}_${idx}`;
      if (block.type === 'hr') return <hr key={k} />;
      if (block.type === 'paragraph') return <p key={k}>{renderInlines(block.inlines, k)}</p>;
      if (block.type === 'heading') {
        const Tag = (`h${block.level}`) as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
        return (
          <Tag
            key={k}
            id={block.id}
            ref={(el: HTMLHeadingElement | null) => {
              if (el) headingElsRef.current.set(block.id, el);
              else headingElsRef.current.delete(block.id);
            }}
          >
            {renderInlines(block.inlines, k)}
          </Tag>
        );
      }
      if (block.type === 'blockquote') return <blockquote key={k}>{renderBlocks(block.blocks, k)}</blockquote>;
      if (block.type === 'alert') {
        return (
          <div key={k} class="sl-md-alert" data-alert={block.kind}>
            <div class="sl-md-alert-title">{ALERT_LABELS[block.kind]}</div>
            {renderBlocks(block.blocks, k)}
          </div>
        );
      }
      if (block.type === 'details') {
        return (
          <details key={k}>
            <summary>{renderInlines(block.summary, `${k}_s`)}</summary>
            {renderBlocks(block.blocks, k)}
          </details>
        );
      }
      if (block.type === 'list') {
        const ListTag = block.ordered ? 'ol' : 'ul';
        return (
          <ListTag key={k} start={block.ordered && block.start !== 1 ? block.start : undefined}>
            {block.items.map((item, itemIdx) => {
              const ik = `${k}_${itemIdx}`;
              const singlePara = item.children.length === 1 && item.children[0]?.type === 'paragraph' ? item.children[0] : null;
              return (
                <li key={ik}>
                  {item.checked !== null ? <input class="sl-md-check" type="checkbox" checked={item.checked} disabled /> : null}
                  {item.checked !== null ? ' ' : null}
                  {singlePara ? renderInlines(singlePara.inlines, ik) : renderBlocks(item.children, ik)}
                </li>
              );
            })}
          </ListTag>
        );
      }
      if (block.type === 'table') {
        const copyTsv = (): void => {
          const lines = [
            block.headers.map((h) => inlinesToPlainText(h)).join('\t'),
            ...block.rows.map((r) => r.map((c) => inlinesToPlainText(c)).join('\t')),
          ];
          copyText(lines.join('\n'), 'TSV copied');
        };
        return (
          <div key={k} class="sl-md-table-wrap">
            <div class="sl-md-code-head">
              <span>{block.rows.length} rows</span>
              <Button size="sm" variant="ghost" onClick={copyTsv}>Copy TSV</Button>
            </div>
            <table class="sl-md-table">
              <thead>
                <tr>
                  {block.headers.map((cell, ci) => (
                    <th key={ci} style={{ textAlign: block.aligns[ci] ?? 'left' }}>
                      {renderInlines(cell, `${k}_h${ci}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, ri) => (
                  <tr key={ri}>
                    {row.map((cell, ci) => (
                      <td key={ci} style={{ textAlign: block.aligns[ci] ?? 'left' }}>
                        {renderInlines(cell, `${k}_r${ri}_${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      if (block.type === 'carousel') {
        const st = carouselMap[k] ?? { idx: 0, mode: 'slides' as CarouselMode };
        const total = block.slides.length;
        const curSlide = clamp(st.idx, 0, Math.max(0, total - 1));
        return (
          <div key={k} class="sl-md-carousel">
            <div class="sl-md-carousel-head">
              <div class="sl-md-actions">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={st.mode === 'grid' || total <= 1}
                  onClick={() => setCarouselMap((m) => ({ ...m, [k]: { ...st, idx: (curSlide - 1 + total) % total } }))}
                >
                  Prev
                </Button>
                <span>Slide {curSlide + 1} / {total}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={st.mode === 'grid' || total <= 1}
                  onClick={() => setCarouselMap((m) => ({ ...m, [k]: { ...st, idx: (curSlide + 1) % total } }))}
                >
                  Next
                </Button>
              </div>
              <Segmented
                value={st.mode}
                options={CAROUSEL_OPTS}
                onChange={(mode) => setCarouselMap((m) => ({ ...m, [k]: { idx: curSlide, mode } }))}
              />
            </div>
            {st.mode === 'grid' ? (
              <div class="sl-md-carousel-grid">
                {block.slides.map((slideBlocks, si) => (
                  <div key={si} class="sl-md-code-card">
                    <div class="sl-md-carousel-stage">{renderBlocks(slideBlocks, `${k}_g${si}`)}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div class="sl-md-carousel-stage">
                {renderBlocks(block.slides[curSlide] ?? [], `${k}_s${curSlide}`)}
              </div>
            )}
          </div>
        );
      }
      const wrapped = Boolean(wrappedMap[k]);
      const tokens = tokenizeCode(block.code, block.lang);
      return (
        <div key={k} class="sl-md-code-card">
          <div class="sl-md-code-head">
            <span>{block.lang || 'text'}</span>
            <div class="sl-md-actions">
              <Button
                size="sm"
                variant="ghost"
                pressed={wrapped}
                onClick={() => setWrappedMap((m) => ({ ...m, [k]: !wrapped }))}
              >
                Wrap
              </Button>
              <Button size="sm" variant="ghost" onClick={() => copyText(block.code, t(lang, 'menu.copied'))}>
                {t(lang, 'menu.copy')}
              </Button>
            </div>
          </div>
          <pre class="sl-md-pre" data-wrap={wrapped ? '1' : undefined}>
            <code>
              {tokens.map((tok, ti) =>
                tok.type === 'plain' ? (
                  markText(tok.text, needle, activeHit, counter)
                ) : (
                  <span key={ti} class={TOKEN_CLASS_MAP[tok.type]}>
                    {markText(tok.text, needle, activeHit, counter)}
                  </span>
                ),
              )}
            </code>
          </pre>
        </div>
      );
    });

  const sourceLines = useMemo(
    () => (sourceMode ? current.content.replace(/\r\n?/g, '\n').split('\n') : []),
    [sourceMode, current.content],
  );
  const visibleSourceLines = sourceLines.length > sourceLineCap ? sourceLines.slice(0, sourceLineCap) : sourceLines;
  const hiddenSourceLines = sourceLines.length - visibleSourceLines.length;

  const bodyView = sourceMode ? (
    <div class="sl-md-source">
      {visibleSourceLines.map((line, idx) => (
        <div key={idx} class="sl-md-source-row">
          <span class="sl-md-source-ln">{idx + 1}</span>
          <span class="sl-md-source-code">{markText(line, needle, activeHit, counter)}</span>
        </div>
      ))}
      {hiddenSourceLines > 0 ? (
        <div class="sl-dialog-foot">
          <span class="sl-md-stats">
            {visibleSourceLines.length} / {sourceLines.length} lines
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setSourceLineCap((prev) => prev + SOURCE_LINE_STEP)}
          >
            {hiddenSourceLines >= SOURCE_LINE_STEP
              ? 'Show more lines (+2000)'
              : `Show more lines (+${hiddenSourceLines})`}
          </Button>
        </div>
      ) : null}
    </div>
  ) : (
    <article
      class="sl-md-prose"
      data-width={typoWidth === 'default' ? undefined : typoWidth}
      data-size={typoSize === 'md' ? undefined : typoSize}
      data-font={typoFont === 'sans' ? undefined : typoFont}
    >
      {doc.frontmatter.length > 0 ? (
        <dl class="sl-md-frontmatter">
          {doc.frontmatter.map(([fk, fv], idx) => (
            <Fragment key={idx}>
              <dt>{markText(fk, needle, activeHit, counter)}</dt>
              <dd>{markText(fv, needle, activeHit, counter)}</dd>
            </Fragment>
          ))}
        </dl>
      ) : null}
      {renderBlocks(doc.blocks, 'b')}
    </article>
  );

  const hitTotal = counter.count;
  const safeHit = hitTotal > 0 ? clamp(activeHit, 0, hitTotal - 1) : 0;

  useEffect(() => {
    if (safeHit !== activeHit) setActiveHit(safeHit);
  }, [safeHit, activeHit]);

  useEffect(() => {
    if (!findOpen || !needle || hitTotal === 0) return;
    const mark = scrollerRef.current?.querySelector<HTMLElement>('.sl-md-mark[data-current="1"]');
    mark?.scrollIntoView({ block: 'nearest' });
  }, [findOpen, needle, safeHit, hitTotal, sourceMode]);

  const readMins = Math.max(1, Math.ceil(doc.wordCount / 220));

  return (
    <div
      class="sl-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div class="sl-md-modal" data-full={fullScreen ? '1' : undefined} role="dialog" aria-modal="true" aria-label={current.name}>
        <div class="sl-md-toolbar">
          <div class="sl-md-actions">
            <IconButton
              label="Back (Alt+Left)"
              disabled={history.index <= 0}
              onClick={() => setHistory((h) => ({ ...h, index: Math.max(0, h.index - 1) }))}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M8.75 3L4.75 7L8.75 11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </IconButton>
            <IconButton
              label="Forward (Alt+Right)"
              disabled={history.index >= history.stack.length - 1}
              onClick={() => setHistory((h) => ({ ...h, index: Math.min(h.stack.length - 1, h.index + 1) }))}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M5.25 3L9.25 7L5.25 11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </IconButton>
          </div>

          <div class="sl-md-title-wrap">
            <span class="sl-md-title" title={current.path}>{current.name}</span>
            <span class="sl-md-stats">{readMins} min · {doc.wordCount} words · {doc.imageCount} images</span>
          </div>

          <div class="sl-md-actions">
            <IconButton
              label="Table of contents"
              active={tocOpen}
              disabled={doc.headings.length === 0 || sourceMode}
              onClick={() => setTocOpen((v) => !v)}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M2.5 3.5H11.5M2.5 7H8.5M2.5 10.5H10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
            </IconButton>
            <IconButton
              label="Find (Ctrl+F)"
              active={findOpen}
              onClick={() => {
                setFindOpen((v) => {
                  const next = !v;
                  if (next) setTimeout(() => findInputRef.current?.focus(), 0);
                  return next;
                });
              }}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <circle cx="6.2" cy="6.2" r="3.7" stroke="currentColor" stroke-width="1.4" />
                <path d="M9.1 9.1L11.6 11.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
            </IconButton>
            <IconButton label="Source view" active={sourceMode} onClick={() => setSourceMode((v) => !v)}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M4.8 4.2L2 7L4.8 9.8M9.2 4.2L12 7L9.2 9.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </IconButton>
            <Button size="sm" variant="ghost" pressed={typoOpen} title="Typography" onClick={() => setTypoOpen((v) => !v)}>
              Aa
            </Button>
            <IconButton label={t(lang, 'reader.copy')} onClick={() => copyText(current.content, t(lang, 'reader.copied'))}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <rect x="4.5" y="4.5" width="7" height="7" rx="1.4" stroke="currentColor" stroke-width="1.3" />
                <path d="M9.5 4.5V3.4C9.5 2.9 9.1 2.5 8.6 2.5H3.4C2.9 2.5 2.5 2.9 2.5 3.4V8.6C2.5 9.1 2.9 9.5 3.4 9.5H4.5" stroke="currentColor" stroke-width="1.3" />
              </svg>
            </IconButton>
            {data.bypassClick && current.path === data.path ? (
              <IconButton label={t(lang, 'reader.openExternal')} onClick={() => data.bypassClick?.(current.path)}>
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path d="M5.5 3H11V8.5M11 3L4 10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </IconButton>
            ) : null}
            <IconButton label="Fullscreen" active={fullScreen} onClick={() => setFullScreen((v) => !v)}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M2.5 5.2V2.5H5.2M8.8 2.5H11.5V5.2M11.5 8.8V11.5H8.8M5.2 11.5H2.5V8.8" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </IconButton>
            <IconButton label={t(lang, 'reader.close')} onClick={onClose}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
              </svg>
            </IconButton>
          </div>

          {typoOpen ? (
            <div class="sl-md-typo-pop">
              <div class="sl-md-typo-row">
                <span>Width</span>
                <Segmented value={typoWidth} options={WIDTH_OPTS} onChange={setTypoWidth} />
              </div>
              <div class="sl-md-typo-row">
                <span>Size</span>
                <Segmented value={typoSize} options={SIZE_OPTS} onChange={setTypoSize} />
              </div>
              <div class="sl-md-typo-row">
                <span>Font</span>
                <Segmented value={typoFont} options={FONT_OPTS} onChange={setTypoFont} />
              </div>
            </div>
          ) : null}

          <div ref={progressRef} class="sl-md-progress" style={{ transform: 'scaleX(0)' }} />
        </div>

        {findOpen ? (
          <div class="sl-md-find">
            <input
              ref={findInputRef}
              class="sl-md-find-input"
              type="search"
              value={findQuery}
              placeholder="Find in document…"
              aria-label="Find in document"
              onInput={(e) => {
                setFindQuery(e.currentTarget.value);
                setActiveHit(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hitTotal > 0) {
                  e.preventDefault();
                  setActiveHit((h) => (e.shiftKey ? (h - 1 + hitTotal) % hitTotal : (h + 1) % hitTotal));
                }
              }}
            />
            <span class="sl-md-find-count">{hitTotal === 0 ? '0/0' : `${safeHit + 1}/${hitTotal}`}</span>
            <IconButton
              label="Previous match"
              disabled={hitTotal === 0}
              onClick={() => setActiveHit((h) => (h - 1 + hitTotal) % hitTotal)}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M3.5 8.5L7 5L10.5 8.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </IconButton>
            <IconButton
              label="Next match"
              disabled={hitTotal === 0}
              onClick={() => setActiveHit((h) => (h + 1) % hitTotal)}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M3.5 5.5L7 9L10.5 5.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </IconButton>
            <IconButton label="Close find" onClick={() => setFindOpen(false)}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M4 4L10 10M10 4L4 10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
            </IconButton>
          </div>
        ) : null}

        <div class="sl-md-workspace">
          {tocOpen && !sourceMode && doc.headings.length > 0 ? (
            <nav class="sl-md-toc" aria-label="Table of contents">
              {doc.headings.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  class="sl-md-toc-item"
                  data-level={String(h.level)}
                  data-active={activeHeading === h.id ? '1' : undefined}
                  title={h.text}
                  onClick={() => scrollToHeading(h.id)}
                >
                  {h.text}
                </button>
              ))}
            </nav>
          ) : null}

          <div ref={scrollerRef} class="sl-md-scroller">
            {bodyView}
          </div>
        </div>
      </div>
    </div>
  );
}
