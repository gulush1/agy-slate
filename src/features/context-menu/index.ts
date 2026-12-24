import { createElement } from 'preact';
import {
  HOST_SEL,
  getActiveConversationId,
  getHostReduxStore,
  insertSlashCommand,
} from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';
import { t, type ResolvedLang } from '../../shared/i18n';
import { ContextMenuView, type ContextMenuEntry } from './ContextMenuView';

interface ContextMenuPayload {
  selection: string;
  x: number;
  y: number;
}

const EXCLUDED_TARGET_SEL = [
  'input',
  'textarea',
  'select',
  'a',
  'button',
  'pre',
  'code',
  '.monaco-editor',
  '.cm-editor',
  '[role="dialog"]',
  '[role="menu"]',
  'aside',
  '#slate-v2-portal',
  '.agy-selection-pill',
  '[data-side-panel-focus-scope="true"]',
  '[data-testid="diff-line-count"]',
].join(', ');

const SIDE_QUESTION_EDITOR_SEL =
  '[data-side-panel-focus-scope="true"] [contenteditable="true"], [data-testid="side-question-panel"] [contenteditable="true"]';
const SELECTION_BTW_FALLBACK_SEL = '[data-testid="selection-btw-button"]';
const FOCUS_RETRY_MS = 80;

function parsePayload(raw: unknown): ContextMenuPayload | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const rec = raw as Record<string, unknown>;
  const x = typeof rec.x === 'number' && Number.isFinite(rec.x) ? rec.x : 0;
  const y = typeof rec.y === 'number' && Number.isFinite(rec.y) ? rec.y : 0;
  const selection = typeof rec.selection === 'string' ? rec.selection : '';
  return { selection, x, y };
}

function shouldSkipTarget(target: Element): boolean {
  if (!target.closest(HOST_SEL.conversationView)) return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return target.closest(EXCLUDED_TARGET_SEL) !== null;
}

function tryDispatch(store: { dispatch: (action: unknown) => unknown }, action: unknown): boolean {
  try {
    store.dispatch(action);
    return true;
  } catch {
    return false;
  }
}

export function createContextMenuModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let focusTimer: number | null = null;
  let listenerAttached = false;

  const clearFocusTimer = (): void => {
    if (focusTimer !== null) {
      window.clearTimeout(focusTimer);
      focusTimer = null;
    }
  };

  const focusSideQuestionEditor = (): void => {
    clearFocusTimer();
    const immediate = document.querySelector<HTMLElement>(SIDE_QUESTION_EDITOR_SEL);
    if (immediate) {
      immediate.focus();
      return;
    }
    focusTimer = window.setTimeout(() => {
      focusTimer = null;
      document.querySelector<HTMLElement>(SIDE_QUESTION_EDITOR_SEL)?.focus();
    }, FOCUS_RETRY_MS);
  };

  const copyText = (text: string): void => {
    if (!ctx || !text) return;
    const runtime = ctx;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => runtime.showToast(t(runtime.getLanguage(), 'menu.copied'), 'success'),
        () => void 0,
      );
    }
  };

  const openSideChat = (selection: string): void => {
    if (!ctx) return;
    const store = getHostReduxStore();
    const cascadeId = getActiveConversationId();
    if (store && cascadeId) {
      const panelScope = { kind: 'cascadeId', cascadeId };
      const content = { type: 'sideQuestionView', sideQuestionView: {} };
      const okV2 = tryDispatch(store, {
        type: 'sidePanelV2/setContent',
        payload: { panelScope, content, tabId: 'side_question__draft' },
      });
      const okV1 = tryDispatch(store, {
        type: 'sidePanel/setContent',
        payload: { panelScope, content, tabId: 'side_question__draft' },
      });
      const okOpen = tryDispatch(store, {
        type: 'sidePanel/setSidePanelOpen',
        payload: { panelScope, isOpen: true },
      });
      if (selection) {
        tryDispatch(store, {
          type: 'sideQuestion/enqueueDraftSideQuestionQuote',
          payload: { parentCascadeId: cascadeId, text: selection },
        });
      }
      if (okV2 || okV1 || okOpen) {
        focusSideQuestionEditor();
        return;
      }
    }
    if (selection) {
      const fallbackBtn = document.querySelector<HTMLElement>(SELECTION_BTW_FALLBACK_SEL);
      if (fallbackBtn) {
        fallbackBtn.click();
        focusSideQuestionEditor();
        return;
      }
    }
    ctx.showToast(t(ctx.getLanguage(), 'menu.composerBusy'), 'warning');
  };

  const runSlash = (cmd: string, quote?: string): void => {
    if (!ctx) return;
    const runtime = ctx;
    const autoSubmit = cmd === '/compact' || cmd === '/learn';
    void insertSlashCommand(cmd, { quote, autoSubmit }).then((ok) => {
      if (!ok) {
        runtime.showToast(t(runtime.getLanguage(), 'menu.composerBusy'), 'warning');
      }
    });
  };

  const buildItems = (selection: string, lang: ResolvedLang): ContextMenuEntry[] => {
    if (selection) {
      return [
        { id: 'copy', label: t(lang, 'menu.copy'), onSelect: () => copyText(selection) },
        { type: 'sep', id: 'sep-1' },
        {
          id: 'btw',
          label: t(lang, 'menu.btwSelection'),
          primary: true,
          onSelect: () => openSideChat(selection),
        },
        {
          id: 'plan',
          label: t(lang, 'menu.planSelection'),
          kbd: '/plan',
          onSelect: () => runSlash('/plan', selection),
        },
        { type: 'sep', id: 'sep-2' },
        {
          id: 'compact',
          label: t(lang, 'menu.compact'),
          kbd: '/compact',
          onSelect: () => runSlash('/compact'),
        },
        {
          id: 'learn',
          label: t(lang, 'menu.learn'),
          kbd: '/learn',
          onSelect: () => runSlash('/learn'),
        },
        {
          id: 'grill-me',
          label: t(lang, 'menu.grill'),
          kbd: '/grill-me',
          onSelect: () => runSlash('/grill-me', selection),
        },
      ];
    }
    return [
      {
        id: 'btw',
        label: t(lang, 'menu.btwOpen'),
        kbd: '/btw',
        primary: true,
        onSelect: () => openSideChat(''),
      },
      { type: 'sep', id: 'sep-1' },
      {
        id: 'compact',
        label: t(lang, 'menu.compact'),
        kbd: '/compact',
        onSelect: () => runSlash('/compact'),
      },
      {
        id: 'learn',
        label: t(lang, 'menu.learn'),
        kbd: '/learn',
        onSelect: () => runSlash('/learn'),
      },
      {
        id: 'grill-me',
        label: t(lang, 'menu.grill'),
        kbd: '/grill-me',
        onSelect: () => runSlash('/grill-me'),
      },
    ];
  };

  const onContextMenu = (event: MouseEvent): void => {
    if (!ctx || event.shiftKey) return;
    const rawTarget = event.target;
    const target =
      rawTarget instanceof Element
        ? rawTarget
        : rawTarget instanceof Node
          ? rawTarget.parentElement
          : null;
    if (!target || shouldSkipTarget(target)) return;
    const selection = window.getSelection()?.toString().trim() ?? '';
    event.preventDefault();
    event.stopPropagation();
    const x = event.clientX;
    const y = event.clientY;
    ctx.portal.open('context-menu', new DOMRect(x, y, 1, 1), { selection, x, y });
  };

  return {
    id: 'context-menu',
    isEnabled(config: SlateConfig): boolean {
      return config.contextMenu;
    },
    mount(runtimeCtx: RuntimeContext): void {
      ctx = runtimeCtx;
      runtimeCtx.portal.registerView('context-menu', ({ onClose, anchor, data }) => {
        const parsed = parsePayload(data);
        const x = parsed ? parsed.x : (anchor?.x ?? 0);
        const y = parsed ? parsed.y : (anchor?.y ?? 0);
        const selection = parsed ? parsed.selection : '';
        const lang = runtimeCtx.getLanguage();
        return createElement(ContextMenuView, {
          x,
          y,
          selection,
          ariaLabel: t(lang, 'settings.contextMenu'),
          items: buildItems(selection, lang),
          onClose,
        });
      });
      if (!listenerAttached) {
        document.addEventListener('contextmenu', onContextMenu, true);
        listenerAttached = true;
      }
    },
    destroy(): void {
      clearFocusTimer();
      if (listenerAttached) {
        document.removeEventListener('contextmenu', onContextMenu, true);
        listenerAttached = false;
      }
      ctx?.portal.unregisterView('context-menu');
      ctx = null;
    },
  };
}
