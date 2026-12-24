export const HOST_SEL = {
  root: '#root',
  conversationView: '[data-testid="conversation-view"]',
  autoscrollViewport: '[data-testid="autoscroll-viewport"]',
  agentInputBox: '[data-testid="agent-input-box"]',
  lexicalEditor: '[data-lexical-editor="true"]',
  composerCard: '.surface-composer-card:not(.agy-floating-composer-pill .surface-composer-card)',
  composerFooter: '.agy-composer-footer',
  inputBottomToolbar: '[data-testid="input-box-bottom-toolbar"]',
  inputCancelButton: '[data-testid="input-cancel-button"]',
  stopButton: '[data-testid="stop-button"]',
  modelSelectorTrigger: '[data-testid="model-selector-trigger"]',
  modelSelectorPanel: '[data-testid="model-selector-panel"]',
  sidebar: '[data-testid="conversation-list-sidebar"]',
  sidebarSplit: '[data-testid="sidebar-split"]',
  sidebarNavItems: '[data-testid="sidebar-navigation-items"]',
  sidebarRow: '[data-testid="conversation-row-sidebar"]',
  subagentTabConversation: '[data-testid="subagent-tab-conversation"]',
  pluginsButton: '[data-testid="plugins-button"]',
  automationsButton: '[data-testid="automations-button"]',
  projectHeader: '[data-testid="project-header"]',
  overviewPanelHost: '[data-testid="overview-panel-host"]',
  overviewPanel: '[data-testid="overview-panel"]',
  overviewGutter: '[data-testid="overview-panel-host-gutter"]',
  workedFor: '[data-testid="worked-for-collapsible"]',
  agentResponse: '[data-testid="agent-response"]',
  plannerResponse: '[data-testid="planner-response-text"]',
  statusLoadingSpinner: '[data-testid="status-loading-spinner"]',
  statusTaskRunning: '[data-testid="status-task-running"]',
  attentionDot: '[data-testid="attention-dot"]',
  statusUnreadDot: '[data-testid="status-unread-dot"]',
  popupOpen: '[data-popup-open]',
  baseUiPortal: '[data-base-ui-portal]',
  pulseChip: '.sv2-pulse-chip',
  tooltipOrHover: '[data-hover-card-popup], [data-tooltip-popup], [role="tooltip"]',
} as const;

export const RUNNING_STATUS_SEL = `${HOST_SEL.statusLoadingSpinner}, ${HOST_SEL.statusTaskRunning}`;

const LIGHT_CLASSES = ['theme-light', 'light-theme', 'light', 'vscode-light'];
const DARK_CLASSES = ['theme-dark', 'dark-theme', 'dark', 'vscode-dark'];
const HOST_MARKER_SEL = `${HOST_SEL.sidebar}, ${HOST_SEL.agentInputBox}, ${HOST_SEL.conversationView}, ${HOST_SEL.sidebarSplit}`;
const EXCLUDED_ANCHOR_ANCESTOR = `.agy-home, aside, ${HOST_SEL.sidebar}, ${HOST_SEL.sidebarRow}, ${HOST_SEL.subagentTabConversation}, [hidden], [inert], [aria-hidden="true"]`;
const BUSY_CONTROL_SEL = `${HOST_SEL.inputCancelButton}, ${HOST_SEL.stopButton}`;
const UUID_EXACT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_PATH_RE = /\/c\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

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
      const h0 = hex[0];
      const h1 = hex[1];
      const h2 = hex[2];
      if (!h0 || !h1 || !h2) return null;
      r = parseInt(h0 + h0, 16);
      g = parseInt(h1 + h1, 16);
      b = parseInt(h2 + h2, 16);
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

export function isAllowedHostUrl(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const proto = location.protocol;
  if (proto === 'devtools:' || proto === 'about:' || proto === 'chrome:') return false;
  return !location.href.toLowerCase().includes('launchpad');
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
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--background');
      const lum = parseCssLuminance(bg);
      if (lum !== null) return lum > 0.5;
    }
  }
  return false;
}

export function getActiveConversationId(scope?: ParentNode | null): string | null {
  if (scope instanceof Element) {
    const closestId = scope.closest('[data-cascade-id]')?.getAttribute('data-cascade-id');
    if (closestId && UUID_EXACT_RE.test(closestId)) return closestId;
  }
  const container = scope ?? document.querySelector(HOST_SEL.conversationView) ?? document;
  const scopedId = container.querySelector('[data-cascade-id]')?.getAttribute('data-cascade-id');
  if (scopedId && UUID_EXACT_RE.test(scopedId)) return scopedId;
  const pathMatch = UUID_PATH_RE.exec(location.pathname);
  if (pathMatch?.[1]) return pathMatch[1];
  const selectedId = document
    .querySelector(`${HOST_SEL.sidebarRow}[data-selected="true"]`)
    ?.getAttribute('data-cascade-id');
  return selectedId && UUID_EXACT_RE.test(selectedId) ? selectedId : null;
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
  if (stopBtn && stopBtn.getClientRects().length > 0) return true;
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

export function insertSlashCommand(cmd: string): boolean {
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
  if (!inserted && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(cmd).catch(() => void 0);
  }
  return inserted;
}
