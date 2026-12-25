export const HOST_SEL = {
  root: '#root',
  homeRoot: '.agy-home',
  homeGreeting: '[data-testid="home-greeting"]',
  conversationView: '[data-testid="conversation-view"]',
  autoscrollViewport: '[data-testid="autoscroll-viewport"]',
  agentInputBox: '[data-testid="agent-input-box"]',
  lexicalEditor: '[data-lexical-editor="true"]',
  composerCard: '.surface-composer-card:not(.agy-floating-composer-pill .surface-composer-card)',
  composerFooter: '.agy-composer-footer',
  inputBottomToolbar: '[data-testid="input-box-bottom-toolbar"]',
  sendButton: '[data-testid="send-button"]',
  sendButtonPending: '[data-testid="send-button-pending"]',
  inputCancelButton: '[data-testid="input-cancel-button"]',
  stopButton: '[data-testid="stop-button"]',
  voiceLivePill: '[data-testid="voice-live-pill"]',
  voiceRecordTooltip: '[data-tooltip-id="input-send-button-record-tooltip"]',
  permissionsTrigger: '[data-testid="permissions-selector-trigger"]',
  permissionsMenu: '[data-testid="permissions-menu"]',
  modelSelectorTrigger: '[data-testid="model-selector-trigger"]',
  modelSelectorPanel: '[data-testid="model-selector-panel"]',
  settingsSidebar: '[data-testid="settings-sidebar"]',
  settingsMainScroller: '[data-testid="settings-main-scroller"]',
  thinkingTrigger: '[data-testid="thinking-collapsible-trigger"]',
  changedFilesHeader: '[data-testid="changed-files-card-header"]',
  userBubble: '[data-testid="user-message-bubble"]',
  sidebar: '[data-testid="conversation-list-sidebar"]',
  sidebarSplit: '[data-testid="sidebar-split"]',
  sidebarNavItems: '[data-testid="sidebar-navigation-items"]',
  sidebarRow: '[data-testid="conversation-row-sidebar"]',
  subagentTabConversation: '[data-testid="subagent-tab-conversation"]',
  newConversationButton: '[data-testid="new-conversation-button"]',
  appIconNewConversationButton: '[data-testid="app-icon-new-conversation-button"]',
  sidebarAddProjectButton: '[data-testid="sidebar-add-project-button"]',
  toggleMaximizePane: '[data-testid="toggle-maximize-pane"]',
  conversationSplitSubmenu: '[data-testid="conversation-split-submenu"]',
  pluginsButton: '[data-testid="plugins-button"]',
  automationsButton: '[data-testid="automations-button"]',
  projectHeader: '[data-testid="project-header"]',
  overviewPanelHost: '[data-testid="overview-panel-host"]',
  overviewPanel: '[data-testid="overview-panel"]',
  overviewGutter: '[data-testid="overview-panel-host-gutter"]',
  overviewRowPlugins: '[data-testid="overview-panel-row-plugins"]',
  overviewRowTerminal: '[data-testid="overview-panel-row-terminal"]',
  contextMenuPopup: '[data-testid="context-menu-popup"]',
  contextMenuSubmenuPopup: '[data-testid="context-menu-submenu-popup"]',
  workedFor: '[data-testid="worked-for-collapsible"]',
  toolGroup: '[data-testid="tool-group-collapsible"]',
  stepPlan: '[data-testid="step-plan"]',
  agentResponse: '[data-testid="agent-response"]',
  plannerResponse: '[data-testid="planner-response-text"]',
  statusLoadingSpinner: '[data-testid="status-loading-spinner"]',
  statusTaskRunning: '[data-testid="status-task-running"]',
  attentionDot: '[data-testid="attention-dot"]',
  statusUnreadDot: '[data-testid="status-unread-dot"]',
  popupOpen: '[data-popup-open]',
  baseUiPortal: '[data-base-ui-portal]',
  pulseChip: '.sv2-pulse-chip',
  ctxRing: '.sv2-ctx-ring',
  tooltipOrHover: '[data-hover-card-popup], [data-tooltip-popup], [role="tooltip"]',
} as const;

export const RUNNING_STATUS_SEL = `${HOST_SEL.statusLoadingSpinner}, ${HOST_SEL.statusTaskRunning}`;

export interface HostReduxStore {
  dispatch: (a: unknown) => unknown;
  getState: () => Record<string, unknown>;
}

interface RefBox<T extends object> {
  deref(): T | undefined;
}

interface FiberContextDep {
  memoizedValue?: unknown;
  next?: FiberContextDep | null;
}

interface FiberStateNode {
  memoizedState?: unknown;
  next?: FiberStateNode | null;
}

interface FiberNode {
  child?: FiberNode | null;
  sibling?: FiberNode | null;
  memoizedProps?: Record<string, unknown> | null;
  memoizedState?: FiberStateNode | null;
  dependencies?: { firstContext?: FiberContextDep | null } | null;
  stateNode?: unknown;
}

const LIGHT_CLASSES = ['theme-light', 'light-theme', 'light', 'vscode-light'];
const DARK_CLASSES = ['theme-dark', 'dark-theme', 'dark', 'vscode-dark'];
const HOST_MARKER_SEL = `${HOST_SEL.sidebar}, ${HOST_SEL.agentInputBox}, ${HOST_SEL.conversationView}, ${HOST_SEL.sidebarSplit}`;
const EXCLUDED_ANCHOR_ANCESTOR = `.agy-home, aside, ${HOST_SEL.sidebar}, ${HOST_SEL.sidebarRow}, ${HOST_SEL.subagentTabConversation}, [hidden], [inert], [aria-hidden="true"]`;
const BUSY_CONTROL_SEL = `${HOST_SEL.inputCancelButton}, ${HOST_SEL.stopButton}`;
const SLASH_OPTION_SEL = '[data-testid="slash-command-menu"] [role="option"], [data-testid="slash-command-menu"] [role="menuitem"], [role="listbox"] [role="option"]';
const EXCLUDED_CASCADE_ANCESTOR = `${HOST_SEL.subagentTabConversation}, ${HOST_SEL.autoscrollViewport}`;
const CHAT_ROUTE_RE = /(?:^|\/)c\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i;
const UUID_EXACT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_STORE_BFS_NODES = 5000;
const MAX_QUOTE_LEN = 1200;
const SLASH_WAIT_MS = 420;

let cachedStoreRef: RefBox<HostReduxStore> | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHostReduxStore(value: unknown): value is HostReduxStore {
  return isRecord(value) && typeof value.dispatch === 'function' && typeof value.getState === 'function';
}

function makeRef<T extends object>(value: T): RefBox<T> {
  return typeof WeakRef === 'function' ? new WeakRef(value) : { deref: () => value };
}

function extractStore(candidate: unknown): HostReduxStore | null {
  if (!isRecord(candidate)) return null;
  if (isHostReduxStore(candidate)) return candidate;
  if (isHostReduxStore(candidate.store)) return candidate.store;
  return null;
}

function isExcludedAnchor(el: Element): boolean {
  return el.closest(EXCLUDED_ANCHOR_ANCESTOR) !== null;
}

function findFirstVisible(selector: string, root: ParentNode = document): HTMLElement | null {
  const nodes = root.querySelectorAll<HTMLElement>(selector);
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i];
    if (el && !isExcludedAnchor(el)) return el;
  }
  return null;
}

function srgbToLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function parseCssLuminance(raw: string): number | null {
  const value = raw.trim().toLowerCase();
  if (!value || value === 'transparent') return null;
  let r: number;
  let g: number;
  let b: number;
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      if (!hex[0] || !hex[1] || !hex[2]) return null;
      r = parseInt(hex[0] + hex[0], 16);
      g = parseInt(hex[1] + hex[1], 16);
      b = parseInt(hex[2] + hex[2], 16);
    } else if (hex.length === 6 || hex.length === 8) {
      r = parseInt(hex.slice(0, 2), 16);
      g = parseInt(hex.slice(2, 4), 16);
      b = parseInt(hex.slice(4, 6), 16);
    } else {
      return null;
    }
  } else {
    const rgbMatch = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(value);
    if (!rgbMatch) return null;
    r = Number(rgbMatch[1]);
    g = Number(rgbMatch[2]);
    b = Number(rgbMatch[3]);
  }
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

const LOOPBACK_HOSTNAME_RE = /^(?:127\.0\.0\.1|localhost|\[?::1\]?)$/i;
const EXCLUDED_HTTP_PATH_RE = /^\/(?:viewer|sandbox|stream|api)(?:\/|$)/i;

export function isAllowedHostUrl(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (location.href.toLowerCase().includes('launchpad')) return false;
  const proto = location.protocol;
  if (proto === 'vscode-file:' || proto === 'app:') return true;
  if (proto === 'http:' || proto === 'https:') {
    if (!LOOPBACK_HOSTNAME_RE.test(location.hostname)) return false;
    return !EXCLUDED_HTTP_PATH_RE.test(location.pathname);
  }
  return false;
}

export function getReactFiber(node: object | null | undefined): Record<string, unknown> | null {
  if (!node || typeof node !== 'object') return null;
  const rec = node as Record<string, unknown>;
  const keys = Object.keys(rec);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (!k) continue;
    if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
      const val = rec[k];
      return isRecord(val) ? val : null;
    }
  }
  return null;
}

export function formatTokenCount(tokens: number, opts?: { lower?: boolean }): string {
  if (!Number.isFinite(tokens) || tokens < 0) return '0';
  const lower = Boolean(opts?.lower);
  if (tokens >= 1_000_000_000) {
    return `${(tokens / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}${lower ? 'b' : 'B'}`;
  }
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, '')}${lower ? 'm' : 'M'}`;
  }
  if (tokens >= 1_000) {
    return `${(tokens / 1_000).toFixed(1).replace(/\.0$/, '')}${lower ? 'k' : 'K'}`;
  }
  return String(Math.round(tokens));
}

export function isAntigravityHostPage(): boolean {
  if (!isAllowedHostUrl()) return false;
  const proto = location.protocol;
  if (proto === 'http:' || proto === 'https:') {
    if (document.querySelector(HOST_SEL.root) === null) return false;
    return document.querySelector(HOST_MARKER_SEL) !== null || /\bantigravity\b/i.test(document.title);
  }
  return true;
}

export function isHomeRoute(): boolean {
  if (typeof document === 'undefined') return false;
  const homeEl = document.querySelector(`${HOST_SEL.homeRoot}, ${HOST_SEL.homeGreeting}`);
  if (homeEl && !homeEl.closest('[hidden], [inert], [aria-hidden="true"]')) {
    return true;
  }
  if (location.pathname === '/' || location.pathname === '') {
    return findFirstVisible(HOST_SEL.conversationView) === null;
  }
  return false;
}

export function detectHostLightTheme(): boolean {
  const nodes = [document.body, document.documentElement];
  for (const node of nodes) {
    if (!node) continue;
    const agyAttr = node.getAttribute('data-agy-theme');
    if (agyAttr === 'light') return true;
    if (agyAttr === 'dark') return false;
    const themeAttr = node.getAttribute('data-theme');
    if (themeAttr === 'light') return true;
    if (themeAttr === 'dark') return false;
  }
  for (const node of nodes) {
    if (!node) continue;
    if (LIGHT_CLASSES.some((cls) => node.classList.contains(cls))) return true;
    if (DARK_CLASSES.some((cls) => node.classList.contains(cls))) return false;
  }
  if (typeof getComputedStyle === 'function') {
    for (const node of nodes) {
      if (!node) continue;
      const scheme = getComputedStyle(node).colorScheme.trim().toLowerCase();
      if (scheme === 'light') return true;
      if (scheme === 'dark') return false;
    }
    if (document.documentElement) {
      const lum = parseCssLuminance(getComputedStyle(document.documentElement).getPropertyValue('--background'));
      if (lum !== null) return lum > 0.5;
    }
  }
  return false;
}

export function getHostReduxStore(): HostReduxStore | null {
  try {
    const cached = cachedStoreRef?.deref();
    if (cached && isHostReduxStore(cached)) return cached;
    cachedStoreRef = null;
  } catch {
    cachedStoreRef = null;
  }
  if (typeof document === 'undefined') return null;
  const root = document.getElementById('root') ?? document.body;
  if (!root) return null;
  const rec = root as unknown as Record<string, unknown>;
  const key = Object.keys(rec).find((k) => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'));
  if (!key || !isRecord(rec[key])) return null;
  const rawFiber = rec[key] as Record<string, unknown>;
  const start = (isRecord(rawFiber.current) ? rawFiber.current : rawFiber) as FiberNode;
  const queue: FiberNode[] = [start];
  const seen = new Set<FiberNode>();
  let head = 0;
  let visited = 0;
  while (head < queue.length && visited < MAX_STORE_BFS_NODES) {
    const f = queue[head++];
    if (!f || seen.has(f)) continue;
    seen.add(f);
    visited += 1;
    let found = extractStore(f.memoizedProps?.value) ?? extractStore(f.memoizedProps) ?? extractStore(f.stateNode);
    if (!found) {
      for (let dep = f.dependencies?.firstContext ?? null; dep; dep = dep.next ?? null) {
        found = extractStore(dep.memoizedValue);
        if (found) break;
      }
    }
    if (!found) {
      for (let ms = f.memoizedState ?? null; ms; ms = ms.next ?? null) {
        const val = isRecord(ms.memoizedState) && 'current' in ms.memoizedState ? ms.memoizedState.current : ms.memoizedState;
        found = extractStore(val);
        if (found) break;
      }
    }
    if (found) {
      cachedStoreRef = makeRef(found);
      return found;
    }
    if (f.child) queue.push(f.child);
    if (f.sibling) queue.push(f.sibling);
  }
  return null;
}

function isValidCascadeHost(el: Element | null | undefined): el is Element {
  return Boolean(
    el && !el.matches(HOST_SEL.subagentTabConversation) && el.closest(EXCLUDED_CASCADE_ANCESTOR) === null,
  );
}

export function getActiveConversationId(scope?: ParentNode | null): string | null {
  if (scope instanceof Element) {
    const closestEl = scope.closest('[data-cascade-id]');
    if (isValidCascadeHost(closestEl)) {
      const closestId = closestEl.getAttribute('data-cascade-id');
      if (closestId && UUID_EXACT_RE.test(closestId)) return closestId;
    }
  }
  if (typeof location !== 'undefined') {
    const pathMatch = CHAT_ROUTE_RE.exec(location.pathname);
    if (pathMatch?.[1]) return pathMatch[1];
  }
  if (typeof document === 'undefined') return null;
  const cv = findFirstVisible(HOST_SEL.conversationView) ?? document.querySelector(HOST_SEL.conversationView);
  if (isValidCascadeHost(cv)) {
    const cvId = cv.getAttribute('data-cascade-id');
    if (cvId && UUID_EXACT_RE.test(cvId)) return cvId;
  }
  const selectedRow = document.querySelector(`${HOST_SEL.sidebarRow}[data-selected="true"]`);
  if (isValidCascadeHost(selectedRow)) {
    const selectedId = selectedRow.getAttribute('data-cascade-id');
    if (selectedId && UUID_EXACT_RE.test(selectedId)) return selectedId;
  }
  return null;
}

export function getActiveModelLabel(): string {
  const ctxModel = document.getElementById('context-model')?.textContent?.trim();
  if (ctxModel) return ctxModel;
  const trigger = findFirstVisible(HOST_SEL.modelSelectorTrigger);
  if (!trigger) return '';
  return trigger.textContent?.trim() || trigger.getAttribute('aria-label')?.trim() || '';
}

export function isHostStreaming(): boolean {
  const stopBtn = findFirstVisible(BUSY_CONTROL_SEL);
  if (
    stopBtn &&
    !stopBtn.hidden &&
    !stopBtn.classList.contains('hidden') &&
    !stopBtn.hasAttribute('disabled')
  ) {
    return true;
  }
  const activeRow = document.querySelector(`${HOST_SEL.sidebarRow}[data-selected="true"]`);
  if (activeRow?.querySelector(RUNNING_STATUS_SEL)) return true;
  const cv = document.querySelector(HOST_SEL.conversationView);
  return Boolean(cv?.querySelector(RUNNING_STATUS_SEL));
}

export function findComposerFooterAnchor(): HTMLElement | null {
  const inputBox = findFirstVisible(HOST_SEL.agentInputBox);
  const scope: ParentNode = inputBox ?? document;
  const footer = findFirstVisible(HOST_SEL.composerFooter, scope);
  if (footer) return footer;
  const toolbar = findFirstVisible(HOST_SEL.inputBottomToolbar, scope);
  if (toolbar) return toolbar;
  const trigger = findFirstVisible(HOST_SEL.modelSelectorTrigger, scope);
  let parent = trigger?.parentElement ?? null;
  while (parent && parent.classList.contains('min-w-0') && !parent.classList.contains('flex')) {
    parent = parent.parentElement;
  }
  return parent && !isExcludedAnchor(parent) ? parent : null;
}

export function findComposerCardAnchor(): HTMLElement | null {
  return findFirstVisible(HOST_SEL.composerCard) ?? findFirstVisible(HOST_SEL.agentInputBox);
}

function findSlashOption(command: string): HTMLElement | null {
  const target = command.toLowerCase();
  const options = document.querySelectorAll<HTMLElement>(SLASH_OPTION_SEL);
  for (let i = 0; i < options.length; i += 1) {
    const opt = options[i];
    if (!opt) continue;
    const text = (opt.textContent ?? '').trim().toLowerCase();
    if (text === target || text.startsWith(`${target} `) || text.startsWith(`${target}\n`) || text.includes(target)) {
      return opt;
    }
  }
  return null;
}

function waitForSlashOption(command: string): Promise<HTMLElement | null> {
  const immediate = findSlashOption(command);
  if (immediate) return Promise.resolve(immediate);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (el: HTMLElement | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      observer.disconnect();
      resolve(el);
    };
    const observer = new MutationObserver(() => {
      const hit = findSlashOption(command);
      if (hit) finish(hit);
    });
    const timer = setTimeout(() => finish(null), SLASH_WAIT_MS);
    observer.observe(document.body, { childList: true, subtree: true });
  });
}

export async function insertSlashCommand(
  command: string,
  opts?: { quote?: string; autoSubmit?: boolean },
): Promise<boolean> {
  const cmd = command.trim();
  if (!cmd) return false;
  const cv = document.querySelector(HOST_SEL.conversationView) ?? document;
  const editor = findFirstVisible(`${HOST_SEL.lexicalEditor}, [contenteditable="true"], textarea`, cv);
  if (!editor) return false;
  const existing =
    editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement
      ? editor.value
      : (editor.textContent ?? '');
  if (existing.trim().length > 0) return false;
  editor.focus();
  let inserted = false;
  try {
    document.execCommand('selectAll', false);
    inserted = document.execCommand('insertText', false, cmd);
  } catch {
    inserted = false;
  }
  if (!inserted) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(cmd).catch(() => void 0);
    }
    return false;
  }
  const option = await waitForSlashOption(cmd);
  if (option) {
    option.click();
  }
  const quote = opts?.quote?.trim().slice(0, MAX_QUOTE_LEN) ?? '';
  if (quote) {
    await new Promise((r) => setTimeout(r, 32));
    editor.focus();
    try {
      document.execCommand('insertText', false, ` ${quote}`);
    } catch {
      void 0;
    }
  }
  if (opts?.autoSubmit) {
    await new Promise((r) => setTimeout(r, 48));
    const sendBtn = findFirstVisible(HOST_SEL.sendButton, cv) as HTMLButtonElement | null;
    if (sendBtn && !sendBtn.disabled) {
      sendBtn.click();
    }
  }
  return true;
}
