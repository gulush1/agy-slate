// Obsidian Prism — Native Sidebar Memory Button & Claude-style Floating Matte Memory Modal
(function (root) {
  'use strict';

  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const MODAL_ID = 'ag-prism-memory-modal';
  const SB_BTN_TESTID = 'ag-prism-memory-button';
  const CALL_TIMEOUT_MS = 15000;
  const SEARCH_DEBOUNCE_MS = 220;
  const NAV_SYNC_DEBOUNCE_MS = 60;
  const CONFIRM_RESET_MS = 3600;
  const MEMORY_TYPES = ['project', 'user', 'feedback', 'reference'];
  const VALID_TABS = ['core', 'topics', 'sessions', 'search', 'daemon'];

  const LAYERS_PATHS = [
    'M12 3 3.5 7.5 12 12l8.5-4.5L12 3Z',
    'M3.5 12 12 16.5 20.5 12',
    'M3.5 16.5 12 21l8.5-4.5',
  ];

  const COPY = {
    en: {
      memory: 'Memory',
      filterProjects: 'Filter projects…',
      noProjects: 'No projects found',
      noScopeSelected: 'Select a project',
      daemonRunning: 'Daemon running',
      daemonPaused: 'Daemon paused',
      daemonOffline: 'Offline',
      queuedShort: (n) => `${n} queued`,
      dreamNow: 'Dream Now',
      dreamQueued: 'Dream queued',
      close: 'Close (Esc)',
      tabCore: 'Core',
      tabTopics: 'Topics',
      tabSessions: 'Sessions',
      tabSearch: 'Search',
      tabDaemon: 'Daemon',
      offlineTitle: 'Memory Daemon is offline or unreachable.',
      bridgeUnavailable: 'Memory bridge is unavailable in this window.',
      daemonTimeout: 'Memory Daemon timed out (15s).',
      retry: 'Retry',
      loading: 'Loading…',
      summaryTitle: 'Summary',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved',
      delete: 'Delete',
      confirmDelete: 'Confirm delete?',
      deleted: 'Deleted',
      cancel: 'Cancel',
      memoryPlaceholder: '# Project Memory\n\nKey architectural facts, conventions, and user preferences…',
      learnedPlaceholder: '# Learned Session Notes\n\nExtracted facts awaiting dream consolidation…',
      topicsHeader: 'Topic Files',
      addFactBtn: '+ Add Fact',
      closeFactBtn: 'Close Form',
      factPlaceholder: 'Write a clear, self-contained fact or preference (min 3 chars)…',
      titlePlaceholder: 'Title (optional)',
      topicPlaceholder: 'Topic slug (optional)',
      whyPlaceholder: 'Why / context (optional)',
      saveFact: 'Save Fact',
      noTopics: 'No topic files in this project yet.',
      archiveSummary: (n) => `claude-import/ archive (${n})`,
      rolloutsHeader: 'Rollout Summaries',
      noRollouts: 'No rollout summaries yet.',
      threadsHeader: 'Recent Processed Threads',
      noThreads: 'No processed threads recorded yet.',
      stepsCount: (n) => `${n} steps`,
      searchPlaceholder: 'Search memory & past chats…',
      thisProject: 'This project',
      allProjects: 'All projects',
      pastChats: 'Past chats',
      searchHint: 'Type at least 2 characters to search across memory & conversations.',
      memoryHitsHeader: (n) => `Memory Hits (${n})`,
      chatHitsHeader: (n) => `Past Conversations (${n})`,
      noSearchHits: 'No matches found.',
      extractRecent: 'Extract Recent',
      reindexAll: 'Reindex All',
      pause: 'Pause',
      resume: 'Resume',
      settingsTitle: 'Daemon Configuration',
      apply: 'Apply',
      applied: 'Applied',
      jobsTitle: 'Job Queue',
      noJobs: 'No recent jobs in queue.',
      actionDone: 'Triggered',
      cfgIdleMinutes: 'Idle minutes',
      cfgMinUserMessages: 'Min user msgs',
      cfgDreamEveryRollouts: 'Dream every N',
      cfgMemoryMdMaxLines: 'MEMORY.md max lines',
      cfgRecallTopK: 'Recall top-K',
      cfgWorkerModel: 'Worker model',
    },
    ru: {
      memory: 'Память',
      filterProjects: 'Фильтр проектов…',
      noProjects: 'Проекты не найдены',
      noScopeSelected: 'Выберите проект',
      daemonRunning: 'Демон активен',
      daemonPaused: 'На паузе',
      daemonOffline: 'Офлайн',
      queuedShort: (n) => `${n} в очереди`,
      dreamNow: 'Dream Now',
      dreamQueued: 'Запущено',
      close: 'Закрыть (Esc)',
      tabCore: 'Ядро',
      tabTopics: 'Топики',
      tabSessions: 'Сессии',
      tabSearch: 'Поиск',
      tabDaemon: 'Демон',
      offlineTitle: 'Memory Daemon недоступен или не запущен.',
      bridgeUnavailable: 'Мост памяти недоступен в этом окне.',
      daemonTimeout: 'Таймаут ответа Memory Daemon (15 с).',
      retry: 'Повторить',
      loading: 'Загрузка…',
      summaryTitle: 'Сводка',
      save: 'Сохранить',
      saving: 'Сохранение…',
      saved: 'Сохранено',
      delete: 'Удалить',
      confirmDelete: 'Точно удалить?',
      deleted: 'Удалено',
      cancel: 'Отмена',
      memoryPlaceholder: '# Память проекта\n\nКлючевые факты об архитектуре, правила и предпочтения…',
      learnedPlaceholder: '# Заметки сессий\n\nИзвлечённые факты до следующей консолидации…',
      topicsHeader: 'Топики проекта',
      addFactBtn: '+ Добавить факт',
      closeFactBtn: 'Скрыть форму',
      factPlaceholder: 'Краткий и самодостаточный факт или правило (от 3 символов)…',
      titlePlaceholder: 'Заголовок (опционально)',
      topicPlaceholder: 'Топик / slug (опционально)',
      whyPlaceholder: 'Причина / контекст (опционально)',
      saveFact: 'Сохранить факт',
      noTopics: 'В этом проекте пока нет топиков.',
      archiveSummary: (n) => `Архив claude-import/ (${n})`,
      rolloutsHeader: 'Сводки сессий (rollout_summaries)',
      noRollouts: 'Сводок сессий пока нет.',
      threadsHeader: 'Обработанные диалоги',
      noThreads: 'Обработанных диалогов пока нет.',
      stepsCount: (n) => `${n} шаг.`,
      searchPlaceholder: 'Поиск по памяти и прошлым чатам…',
      thisProject: 'Этот проект',
      allProjects: 'Все проекты',
      pastChats: 'Прошлые чаты',
      searchHint: 'Введите от 2 символов для полнотекстового поиска FTS5.',
      memoryHitsHeader: (n) => `Совпадения в памяти (${n})`,
      chatHitsHeader: (n) => `Прошлые чаты (${n})`,
      noSearchHits: 'Ничего не найдено.',
      extractRecent: 'Extract Recent',
      reindexAll: 'Reindex All',
      pause: 'Пауза',
      resume: 'Возобновить',
      settingsTitle: 'Параметры демона',
      apply: 'Применить',
      applied: 'Применено',
      jobsTitle: 'Очередь задач',
      noJobs: 'Очередь задач пуста.',
      actionDone: 'Выполнено',
      cfgIdleMinutes: 'Простой (мин)',
      cfgMinUserMessages: 'Мин. сообщений',
      cfgDreamEveryRollouts: 'Dream каждые N',
      cfgMemoryMdMaxLines: 'Макс. строк MEMORY.md',
      cfgRecallTopK: 'Recall top-K',
      cfgWorkerModel: 'Модель воркера',
    },
  };

  function countLines(text) {
    if (text === null || text === undefined || text === '') return 0;
    const normalized = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (!normalized) return 0;
    const lines = normalized.split('\n');
    if (normalized.endsWith('\n') && lines[lines.length - 1] === '') lines.pop();
    return lines.length;
  }

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function pushMergedSegment(out, text, mark) {
    if (!text) return;
    const last = out.length > 0 ? out[out.length - 1] : null;
    if (last && last.mark === mark) {
      last.text += text;
    } else {
      out.push({ text, mark });
    }
  }

  function parseMarkedSnippet(snippet, query) {
    if (snippet === null || snippet === undefined) return [];
    const raw = String(snippet);
    if (!raw) return [];

    const markTagRe = /<mark(?:\s[^>]*)?>([\s\S]*?)<\/mark>/gi;
    if (markTagRe.test(raw)) {
      markTagRe.lastIndex = 0;
      const out = [];
      let cursor = 0;
      let m;
      while ((m = markTagRe.exec(raw)) !== null) {
        if (m.index > cursor) {
          pushMergedSegment(out, raw.slice(cursor, m.index), false);
        }
        if (m[1]) {
          pushMergedSegment(out, m[1], true);
        }
        cursor = m.index + m[0].length;
      }
      if (cursor < raw.length) {
        pushMergedSegment(out, raw.slice(cursor), false);
      }
      return out;
    }

    const qStr = typeof query === 'string' ? query.trim() : '';
    if (!qStr) return [{ text: raw, mark: false }];

    let rawTokens = [];
    try {
      rawTokens = qStr.match(/[\p{L}\p{N}_]{2,}/gu) || [];
    } catch {
      rawTokens = qStr.match(/[A-Za-z0-9_]{2,}/g) || [];
    }
    const seen = new Set();
    const tokens = [];
    for (const tk of rawTokens) {
      const low = tk.toLowerCase();
      if (!seen.has(low)) {
        seen.add(low);
        tokens.push(low);
      }
    }
    tokens.sort((a, b) => b.length - a.length);
    const topTokens = tokens.slice(0, 12);
    if (!topTokens.length) return [{ text: raw, mark: false }];

    let pattern;
    try {
      pattern = new RegExp(topTokens.map(escapeRegExp).join('|'), 'giu');
    } catch {
      pattern = new RegExp(topTokens.map(escapeRegExp).join('|'), 'gi');
    }

    const ranges = [];
    let match;
    while ((match = pattern.exec(raw)) !== null) {
      if (!match[0].length) break;
      ranges.push([match.index, match.index + match[0].length]);
    }
    if (!ranges.length) return [{ text: raw, mark: false }];

    const merged = [];
    for (const [start, end] of ranges) {
      const prev = merged.length ? merged[merged.length - 1] : null;
      if (prev && start <= prev[1]) {
        if (end > prev[1]) prev[1] = end;
      } else {
        merged.push([start, end]);
      }
    }

    const out = [];
    let cursor = 0;
    for (const [start, end] of merged) {
      if (start > cursor) pushMergedSegment(out, raw.slice(cursor, start), false);
      pushMergedSegment(out, raw.slice(start, end), true);
      cursor = end;
    }
    if (cursor < raw.length) pushMergedSegment(out, raw.slice(cursor), false);
    return out;
  }

  function normalizePathForMatch(raw) {
    if (typeof raw !== 'string') return '';
    let val = raw.trim();
    if (!val) return '';
    if (/^file:\/\//i.test(val)) {
      val = val.replace(/^file:\/\/\/?(?:localhost\/)?/i, '');
      try {
        val = decodeURIComponent(val);
      } catch {}
    } else if (/%[0-9A-Fa-f]{2}/.test(val)) {
      try {
        val = decodeURIComponent(val);
      } catch {}
    }
    if (/^\/+[A-Za-z]:/.test(val)) {
      val = val.replace(/^\/+/, '');
    }
    val = val.replace(/[\\/]+/g, '/').replace(/\/+$/, '');
    return val.toLowerCase();
  }

  function encodePathToScopeId(normPathStr) {
    if (!normPathStr) return '';
    if (/^[a-z]:$/.test(normPathStr)) return `--${normPathStr[0]}--`;
    const winMatch = normPathStr.match(/^([a-z]):\/(.*)$/);
    if (winMatch) {
      const rest = winMatch[2].replace(/\/+/g, '-').replace(/[:*?"<>|\0]/g, '');
      return rest ? `--${winMatch[1]}--${rest}--` : `--${winMatch[1]}--`;
    }
    if (normPathStr.includes('/')) {
      const slug = normPathStr.replace(/^\/+/, '').replace(/\/+/g, '-').replace(/[:*?"<>|\0]/g, '');
      return slug ? `--${slug}--` : '';
    }
    return '';
  }

  function matchScopeByHint(scopes, hint) {
    if (!Array.isArray(scopes) || scopes.length === 0) return null;
    if (typeof hint !== 'string') return null;
    const raw = hint.trim();
    if (!raw) return null;
    const rawLower = raw.toLowerCase();
    const normHint = normalizePathForMatch(raw);
    const encodedHint = encodePathToScopeId(normHint);

    for (const s of scopes) {
      if (s && typeof s.scopeId === 'string' && s.scopeId === raw) return s;
    }
    for (const s of scopes) {
      if (s && typeof s.scopeId === 'string' && s.scopeId.toLowerCase() === rawLower) return s;
    }
    if (encodedHint) {
      for (const s of scopes) {
        if (s && typeof s.scopeId === 'string' && s.scopeId.toLowerCase() === encodedHint) return s;
      }
    }
    for (const s of scopes) {
      if (!s) continue;
      const t = typeof s.title === 'string' ? s.title.trim().toLowerCase() : '';
      if (t && t === rawLower) return s;
    }
    if (normHint) {
      for (const s of scopes) {
        if (!s) continue;
        const c = normalizePathForMatch(s.cwd);
        if (c && c === normHint) return s;
      }
      let bestAncestor = null;
      let bestLen = -1;
      for (const s of scopes) {
        if (!s) continue;
        const c = normalizePathForMatch(s.cwd);
        if (c && c.length > 3 && normHint.startsWith(`${c}/`) && c.length > bestLen) {
          bestAncestor = s;
          bestLen = c.length;
        }
      }
      if (bestAncestor) return bestAncestor;
    }
    if (!rawLower.includes('/') && !rawLower.includes('\\')) {
      for (const s of scopes) {
        if (!s) continue;
        const c = normalizePathForMatch(s.cwd);
        if (c && (c === rawLower || c.endsWith(`/${rawLower}`))) return s;
      }
      for (const s of scopes) {
        if (!s || typeof s.scopeId !== 'string') continue;
        const sid = s.scopeId.toLowerCase();
        if (sid === `--${rawLower}--` || sid.endsWith(`-${rawLower}--`)) return s;
      }
    }
    return null;
  }

  function normalizeTab(tab) {
    const clean = String(tab || '').trim().toLowerCase();
    if (clean === 'rollouts') return 'sessions';
    return VALID_TABS.includes(clean) ? clean : 'core';
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return '0 B';
    if (n < 1024) return `${Math.round(n)} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatShortDate(input, lang) {
    if (!input && input !== 0) return '';
    let d = null;
    if (typeof input === 'number' && Number.isFinite(input) && input > 0) {
      d = new Date(input);
    } else if (typeof input === 'string' && input.trim()) {
      const s = input.trim();
      if (/^\d{12,14}$/.test(s)) d = new Date(Number(s));
      else d = new Date(s);
    }
    if (!d || Number.isNaN(d.getTime())) return String(input || '');
    try {
      return d.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return d.toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  function truncateMiddlePath(fullPath, maxChars) {
    const clean = String(fullPath || '').replace(/[\\/]+/g, '/').trim();
    if (!clean) return '';
    const limit = maxChars || 56;
    if (clean.length <= limit) return clean;
    const parts = clean.split('/').filter(Boolean);
    if (parts.length <= 2) return `${clean.slice(0, limit - 1)}…`;
    const tail = parts.slice(-2).join('/');
    const head = parts[0];
    const joined = `${head}/…/${tail}`;
    return joined.length <= limit ? joined : `…/${tail.slice(-(limit - 2))}`;
  }

  function sortScopes(scopes) {
    if (!Array.isArray(scopes)) return [];
    return scopes.slice().sort((a, b) => {
      const aHas = (Number(a?.docCount) || 0) > 0 || (Number(a?.totalBytes) || 0) > 0 ? 1 : 0;
      const bHas = (Number(b?.docCount) || 0) > 0 || (Number(b?.totalBytes) || 0) > 0 ? 1 : 0;
      if (bHas !== aHas) return bHas - aHas;
      const byteDiff = (Number(b?.totalBytes) || 0) - (Number(a?.totalBytes) || 0);
      if (byteDiff !== 0) return byteDiff;
      const docDiff = (Number(b?.docCount) || 0) - (Number(a?.docCount) || 0);
      if (docDiff !== 0) return docDiff;
      const timeDiff = (Number(b?.latestMtimeMs) || 0) - (Number(a?.latestMtimeMs) || 0);
      if (timeDiff !== 0) return timeDiff;
      return String(a?.title || a?.scopeId || '').localeCompare(String(b?.title || b?.scopeId || ''));
    });
  }

  function detectLang(doc, win) {
    const attr = String(doc?.documentElement?.getAttribute?.('data-ag-cs-lang') || '').trim().toLowerCase();
    if (attr === 'ru' || attr.startsWith('ru-')) return 'ru';
    if (attr === 'en' || attr.startsWith('en-')) return 'en';
    const htmlLang = String(doc?.documentElement?.getAttribute?.('lang') || '').trim().toLowerCase();
    if (htmlLang === 'ru' || htmlLang.startsWith('ru-')) return 'ru';
    const navLang = String(
      win?.navigator?.language || (typeof navigator !== 'undefined' ? navigator.language : '') || ''
    )
      .trim()
      .toLowerCase();
    if (navLang.startsWith('ru')) return 'ru';
    return 'en';
  }

  function createLayersIcon(doc, size) {
    const px = String(size || 16);
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', px);
    svg.setAttribute('height', px);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.7');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('data-ag-no-stroke', '1');
    for (const d of LAYERS_PATHS) {
      const p = doc.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    return svg;
  }

  function createCloseIcon(doc) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.9');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('data-ag-no-stroke', '1');
    for (const d of ['M18 6 6 18', 'm6 6 12 12']) {
      const p = doc.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    return svg;
  }

  function readStoreFromFiber(f) {
    if (!f || typeof f !== 'object') return null;
    const p = f.memoizedProps;
    if (p?.value?.store && typeof p.value.store.getState === 'function') return p.value.store;
    if (p?.store && typeof p.store.getState === 'function') return p.store;
    for (let d = f.dependencies?.firstContext; d; d = d.next) {
      const v = d.memoizedValue;
      if (v?.store && typeof v.store.getState === 'function') return v.store;
    }
    return null;
  }

  function collectPageWorkspaceHints(doc, win) {
    const hints = [];
    const pushHint = (v) => {
      const s = typeof v === 'string' ? v.trim() : '';
      if (s && !hints.includes(s)) hints.push(s);
    };

    try {
      const cards = doc?.querySelectorAll?.('[data-ag-mem-project]');
      if (cards && cards.length > 0) {
        for (let i = cards.length - 1; i >= 0; i--) {
          pushHint(cards[i].getAttribute('data-ag-mem-project'));
        }
      }
    } catch {}

    try {
      let store = win?.__agCsEnsureHooks?.()?.store || null;
      if (!store && doc) {
        const rootEl = doc.getElementById?.('root') || doc.body?.firstElementChild || null;
        if (rootEl) {
          const rKey = Object.keys(rootEl).find(
            (k) => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$')
          );
          const rootFiber = rKey ? rootEl[rKey] : null;
          if (rootFiber) {
            const q = [rootFiber];
            let visited = 0;
            while (q.length > 0 && visited < 400) {
              const f = q.shift();
              visited++;
              const st = readStoreFromFiber(f);
              if (st) {
                store = st;
                break;
              }
              if (f.child) q.push(f.child);
              if (f.sibling) q.push(f.sibling);
            }
          }
        }
      }
      const st = store?.getState?.();
      if (st && typeof st === 'object') {
        const activeId =
          st.activeCascadeId ||
          st.chat?.activeCascadeId ||
          st.conversation?.activeConversationId ||
          st.trajectory?.activeCascadeId ||
          '';
        const sums = st.trajectorySummaries?.summaries || null;
        const pushFromSummary = (sum) => {
          if (!sum || typeof sum !== 'object') return;
          const tm = sum.trajectoryMetadata;
          const rawList = [
            ...(Array.isArray(sum.workspaces) ? sum.workspaces : []),
            ...(Array.isArray(tm?.workspaces) ? tm.workspaces : []),
            sum.workspaceUri,
            sum.workspacePath,
            sum.workspace,
            tm?.workspaceUri,
          ];
          for (const w of rawList) {
            if (typeof w === 'string') pushHint(w);
            else if (w && typeof w === 'object') {
              pushHint(w.workspaceFolderAbsoluteUri || w.gitRootAbsoluteUri || w.uri || w.path || '');
            }
          }
        };
        if (activeId && sums && sums[activeId]) {
          pushFromSummary(sums[activeId]);
        }
        pushHint(st.workspace?.uri || st.workspaceUri || '');
        if (sums && typeof sums === 'object' && hints.length === 0) {
          let latestSum = null;
          let latestTs = -1;
          for (const sum of Object.values(sums)) {
            if (!sum || sum.parentConversationId) continue;
            const ts = Number(sum.lastModifiedSec || sum.lastModifiedTime || 0) || 0;
            if (ts > latestTs) {
              latestTs = ts;
              latestSum = sum;
            }
          }
          if (latestSum) pushFromSummary(latestSum);
        }
      }
    } catch {}

    try {
      const titleStr = String(doc?.title || '').trim();
      if (titleStr) {
        const parts = titleStr.split(/\s+[—–-]\s+/);
        for (const p of parts) {
          if (p && !/^antigravity$/i.test(p.trim())) pushHint(p.trim());
        }
      }
    } catch {}

    return hints;
  }

  function createMemoryPanelController(opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const getWin = () => options.win || G;
    const getDoc = () => options.doc || getWin()?.document || null;

    let mounted = false;
    let destroyed = false;
    let listenersBound = false;
    let domReadyBound = false;
    let selfMutating = false;

    let navObserver = null;
    let observedNavTarget = null;
    let rootObserver = null;
    let langObserver = null;
    let navSyncTimer = 0;
    let searchTimer = 0;
    let confirmResetTimer = 0;
    let toastTimer = 0;

    let sidebarBtn = null;
    let modalEl = null;
    let domRefs = null;

    let nextReqId = 0;
    let overviewSeq = 0;
    let scopeSeq = 0;
    let searchSeq = 0;
    const pendingCalls = new Map();

    const state = {
      lang: 'en',
      offline: false,
      errorMsg: '',
      loadingOverview: false,
      loadingScope: false,
      busyAction: '',
      activeTab: 'core',
      scopeFilter: '',
      pendingScopeHint: '',
      selectedScopeId: '',
      overview: {
        config: {},
        daemonState: {},
        scopes: [],
        jobs: [],
        recentThreads: [],
      },
      scopeData: null,
      drafts: new Map(),
      toasts: new Map(),
      showFactForm: false,
      factDraft: {
        fact: '',
        type: 'project',
        title: '',
        topic: '',
        why: '',
      },
      expandedTopicRel: '',
      expandedRolloutRel: '',
      expandedArchiveRel: '',
      archiveDetailsOpen: false,
      confirmDeleteKey: '',
      search: {
        query: '',
        scopeMode: 'current',
        includePastChats: true,
        loading: false,
        searched: false,
        memoryHits: [],
        chatHits: [],
      },
      cfgDraft: null,
      cfgDirty: false,
    };

    function getCopy() {
      const doc = getDoc();
      const win = getWin();
      state.lang = detectLang(doc, win);
      return COPY[state.lang] || COPY.en;
    }

    function mk(tag, className, text) {
      const doc = getDoc();
      const el = doc.createElement(tag);
      if (className) el.className = className;
      if (text !== undefined && text !== null) el.textContent = String(text);
      return el;
    }

    function clearNode(el) {
      if (!el) return;
      while (el.firstChild) el.removeChild(el.firstChild);
    }

    function runSelfMut(fn) {
      const prev = selfMutating;
      selfMutating = true;
      try {
        return fn();
      } finally {
        selfMutating = prev;
      }
    }

    function installBridgeResolver() {
      const win = getWin();
      if (!win) return;
      const resolver = (id, rawRes) => {
        const key = String(id);
        const entry = pendingCalls.get(key);
        if (!entry) return;
        pendingCalls.delete(key);
        if (entry.timer) clearTimeout(entry.timer);
        let parsed = rawRes;
        if (typeof rawRes === 'string') {
          try {
            parsed = JSON.parse(rawRes);
          } catch {
            parsed = { ok: false, status: 500, data: null, error: rawRes };
          }
        }
        entry.resolve(parsed);
      };
      resolver.__agPrismOwner = true;
      win.__agPrismMemoryResolve = resolver;
    }

    function callApi(method, apiPath, reqOpts) {
      const t = getCopy();
      const win = getWin();
      const { query, body } = reqOpts && typeof reqOpts === 'object' ? reqOpts : {};

      if (typeof options.callBridge === 'function') {
        return Promise.resolve()
          .then(() => options.callBridge({ method, path: apiPath, query, body }))
          .then((res) => normalizeBridgeResult(res, t))
          .catch((err) => ({
            ok: false,
            status: 503,
            offline: true,
            data: null,
            error: String(err?.message || err || t.offlineTitle),
          }));
      }

      installBridgeResolver();
      const bridgeFn = win?.__agPrismMemoryCall;
      if (typeof bridgeFn !== 'function') {
        return Promise.resolve({
          ok: false,
          status: 0,
          offline: true,
          data: null,
          error: t.bridgeUnavailable,
        });
      }

      const reqId = ++nextReqId;
      const key = String(reqId);

      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (!pendingCalls.has(key)) return;
          pendingCalls.delete(key);
          resolve({
            ok: false,
            status: 504,
            offline: true,
            data: null,
            error: t.daemonTimeout,
          });
        }, CALL_TIMEOUT_MS);

        pendingCalls.set(key, {
          timer,
          resolve: (rawRes) => resolve(normalizeBridgeResult(rawRes, t)),
          reject: (err) =>
            resolve({
              ok: false,
              status: 503,
              offline: true,
              data: null,
              error: String(err?.message || err || t.offlineTitle),
            }),
        });

        const payload = { id: reqId, method, path: apiPath };
        if (query !== undefined) payload.query = query;
        if (body !== undefined) payload.body = body;

        try {
          bridgeFn(JSON.stringify(payload));
        } catch (err) {
          pendingCalls.delete(key);
          clearTimeout(timer);
          resolve({
            ok: false,
            status: 503,
            offline: true,
            data: null,
            error: String(err?.message || err || t.offlineTitle),
          });
        }
      });
    }

    function normalizeBridgeResult(res, t) {
      if (!res || typeof res !== 'object') {
        return { ok: false, status: 503, offline: true, data: null, error: t.offlineTitle };
      }
      const status = Number(res.status) || 0;
      const errStr = res.error ? String(res.error) : '';
      const isOffline =
        status === 0 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        /offline|econnrefused|unavailable|not running/i.test(errStr);
      const ok = Boolean(res.ok) && !isOffline;
      return {
        ok,
        status,
        offline: !ok && isOffline,
        data: res.data !== undefined ? res.data : null,
        error: ok ? null : errStr || t.offlineTitle,
      };
    }

    function setToast(key, text, kind) {
      state.toasts.set(key, { text, kind: kind || 'ok' });
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toastTimer = 0;
        state.toasts.delete(key);
        if (modalEl) renderActiveTabBody();
      }, 2400);
    }

    function clearConfirmDelete() {
      if (confirmResetTimer) {
        clearTimeout(confirmResetTimer);
        confirmResetTimer = 0;
      }
      state.confirmDeleteKey = '';
    }

    function armOrRunDelete(confirmKey, onConfirmed) {
      if (state.confirmDeleteKey === confirmKey) {
        clearConfirmDelete();
        onConfirmed();
        return;
      }
      clearConfirmDelete();
      state.confirmDeleteKey = confirmKey;
      confirmResetTimer = setTimeout(() => {
        confirmResetTimer = 0;
        if (state.confirmDeleteKey === confirmKey) {
          state.confirmDeleteKey = '';
          if (modalEl) renderActiveTabBody();
        }
      }, CONFIRM_RESET_MS);
      if (modalEl) renderActiveTabBody();
    }

    // --- Part 1: Native Sidebar Button & Observer ---

    function findNavAnchorChild(nav, target) {
      if (!nav || !target) return null;
      let cur = target;
      while (cur && cur.parentElement && cur.parentElement !== nav) {
        cur = cur.parentElement;
      }
      return cur && cur.parentElement === nav ? cur : null;
    }

    function buildSidebarButton() {
      const doc = getDoc();
      const t = getCopy();
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-testid', SB_BTN_TESTID);
      btn.className = 'ag-mem-sb-btn';
      btn.setAttribute('translate', 'no');
      btn.title = t.memory;
      btn.setAttribute('aria-label', t.memory);
      if (modalEl) btn.setAttribute('data-active', '1');
      btn.appendChild(createLayersIcon(doc, 16));
      const span = doc.createElement('span');
      span.textContent = t.memory;
      btn.appendChild(span);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        open();
      });
      return btn;
    }

    function updateSidebarButtonCopy() {
      if (!sidebarBtn) return;
      const t = getCopy();
      if (sidebarBtn.title !== t.memory) sidebarBtn.title = t.memory;
      if (sidebarBtn.getAttribute('aria-label') !== t.memory) {
        sidebarBtn.setAttribute('aria-label', t.memory);
      }
      const span = sidebarBtn.querySelector('span');
      if (span && span.textContent !== t.memory) {
        span.textContent = t.memory;
      }
      if (modalEl) {
        if (sidebarBtn.getAttribute('data-active') !== '1') {
          sidebarBtn.setAttribute('data-active', '1');
        }
      } else if (sidebarBtn.hasAttribute('data-active')) {
        sidebarBtn.removeAttribute('data-active');
      }
    }

    function syncSidebarButton() {
      if (!mounted || destroyed) return;
      const doc = getDoc();
      if (!doc || doc.hidden) return;

      ensureObservers();

      const nav = doc.querySelector('[data-testid="sidebar-navigation-items"]');
      if (!nav) return;

      const existingInDoc = doc.querySelector(`[data-testid="${SB_BTN_TESTID}"]`);
      if (existingInDoc && existingInDoc !== sidebarBtn) {
        runSelfMut(() => existingInDoc.remove());
      }

      if (!sidebarBtn || !sidebarBtn.isConnected) {
        if (!sidebarBtn) sidebarBtn = buildSidebarButton();
        else updateSidebarButtonCopy();
      } else {
        updateSidebarButtonCopy();
      }

      const pluginsBtn = nav.querySelector('[data-testid="plugins-button"]');
      const automationsBtn = !pluginsBtn ? nav.querySelector('[data-testid="automations-button"]') : null;
      const anchor = findNavAnchorChild(nav, pluginsBtn) || findNavAnchorChild(nav, automationsBtn);

      runSelfMut(() => {
        if (anchor) {
          if (anchor.nextElementSibling !== sidebarBtn) {
            nav.insertBefore(sidebarBtn, anchor.nextElementSibling);
          }
        } else if (nav.lastElementChild !== sidebarBtn) {
          nav.appendChild(sidebarBtn);
        }
      });
    }

    function scheduleSidebarSync() {
      if (!mounted || destroyed) return;
      const doc = getDoc();
      if (!doc || doc.hidden) return;
      if (navSyncTimer) return;
      navSyncTimer = setTimeout(() => {
        navSyncTimer = 0;
        syncSidebarButton();
      }, NAV_SYNC_DEBOUNCE_MS);
    }

    const IGNORED_NAV_MUT_SEL =
      '[data-testid="conversation-view"], [data-testid="agent-input-box"], [data-testid="conversation-list-sidebar"], [data-testid="overview-panel"], .agy-overlay';

    function isIgnoredNavTarget(target) {
      if (!target) return false;
      if (modalEl && modalEl.contains(target)) return true;
      const el = target.nodeType === 1 ? target : target.parentElement;
      if (!el) return false;
      if (
        el.isContentEditable ||
        el.getAttribute?.('contenteditable') === 'true' ||
        el.classList?.contains?.('ag-cs-smooth-caret')
      ) {
        return true;
      }
      return Boolean(el.closest?.(IGNORED_NAV_MUT_SEL));
    }

    function onNavMutations(records) {
      if (selfMutating || !mounted || destroyed) return;
      const doc = getDoc();
      if (!doc || doc.hidden) return;
      if (Array.isArray(records)) {
        let hasRelevant = false;
        for (const rec of records) {
          if (!isIgnoredNavTarget(rec?.target)) {
            hasRelevant = true;
            break;
          }
        }
        if (!hasRelevant) return;
      }
      scheduleSidebarSync();
    }

    function disconnectObservers() {
      if (navObserver) {
        navObserver.disconnect();
        navObserver = null;
      }
      observedNavTarget = null;
      observedSplitRoot = null;
      if (rootObserver) {
        rootObserver.disconnect();
        rootObserver = null;
      }
      if (langObserver) {
        langObserver.disconnect();
        langObserver = null;
      }
    }

    let observedSplitRoot = null;
    function ensureObservers() {
      if (!mounted || destroyed) return;
      const doc = getDoc();
      if (!doc || doc.hidden) return;
      const MO = getWin()?.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      if (!MO) return;

      const splitEl = doc.querySelector?.('[data-testid="sidebar-split"]') || null;
      const leftPaneEl = splitEl
        ? doc.querySelector?.('[data-testid="sidebar-split"] > div.flex') || null
        : doc.querySelector?.('aside') || null;
      const desiredTarget = leftPaneEl || splitEl || doc.body || doc.documentElement || null;

      if (!desiredTarget) {
        if (!domReadyBound && typeof doc.addEventListener === 'function') {
          domReadyBound = true;
          doc.addEventListener('DOMContentLoaded', onDomReady, { once: true });
        }
        return;
      }

      if (!navObserver || observedNavTarget !== desiredTarget || !observedNavTarget?.isConnected) {
        if (navObserver) navObserver.disconnect();
        navObserver = new MO(onNavMutations);
        navObserver.observe(desiredTarget, { childList: true, subtree: true });
        observedNavTarget = desiredTarget;
      }

      if (splitEl) {
        if (!rootObserver) {
          const appRoot = doc.getElementById?.('root') || doc.body;
          if (appRoot) {
            rootObserver = new MO(() => {
              if (selfMutating || !mounted || destroyed || doc.hidden) return;
              const curSplit = doc.querySelector?.('[data-testid="sidebar-split"]') || null;
              const curLeft = curSplit ? doc.querySelector?.('[data-testid="sidebar-split"] > div.flex') || null : null;
              if (
                !observedNavTarget ||
                !observedNavTarget.isConnected ||
                observedSplitRoot !== curSplit ||
                (curLeft && observedNavTarget !== curLeft)
              ) {
                ensureObservers();
                scheduleSidebarSync();
              }
            });
            rootObserver.observe(appRoot, { childList: true });
          }
        }
        if (rootObserver && observedSplitRoot !== splitEl) {
          rootObserver.observe(splitEl, { childList: true });
          observedSplitRoot = splitEl;
        }
      } else {
        observedSplitRoot = null;
      }

      if (!langObserver && doc.documentElement) {
        langObserver = new MO(() => {
          if (!mounted || destroyed) return;
          const prevLang = state.lang;
          const nextLang = detectLang(doc, getWin());
          if (prevLang !== nextLang) {
            state.lang = nextLang;
            updateSidebarButtonCopy();
            if (modalEl) renderFullModalChrome();
          }
        });
        langObserver.observe(doc.documentElement, {
          attributes: true,
          attributeFilter: ['data-ag-cs-lang', 'lang'],
        });
      }
    }

    function onDomReady() {
      domReadyBound = false;
      if (!mounted || destroyed) return;
      ensureObservers();
      syncSidebarButton();
    }

    function onVisibilityChange() {
      const doc = getDoc();
      if (!doc || !mounted || destroyed) return;
      if (doc.hidden) {
        if (navSyncTimer) {
          clearTimeout(navSyncTimer);
          navSyncTimer = 0;
        }
        if (navObserver) {
          navObserver.disconnect();
          navObserver = null;
          observedNavTarget = null;
        }
      } else {
        ensureObservers();
        syncSidebarButton();
      }
    }

    let prevFocusEl = null;

    function getModalFocusable() {
      if (!modalEl?.querySelectorAll) return [];
      const nodes = modalEl.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      );
      const out = [];
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        if (!el || el.hidden || el.closest?.('[hidden]')) continue;
        if (typeof el.offsetParent !== 'undefined' && el.offsetParent === null && el !== getDoc()?.activeElement) continue;
        out.push(el);
      }
      return out;
    }

    function onGlobalKeyDown(e) {
      if (!modalEl || !e) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (e.key === 'Tab') {
        const focusable = getModalFocusable();
        if (!focusable.length) {
          e.preventDefault();
          return;
        }
        const doc = getDoc();
        const active = doc?.activeElement || null;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!active || !modalEl.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus?.();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus?.();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus?.();
        }
      }
    }

    // --- Part 3: Data Loading & Scope Selection ---

    function chooseInitialScope(scopes, explicitHint) {
      if (!Array.isArray(scopes) || !scopes.length) return '';
      if (explicitHint) {
        const hit = matchScopeByHint(scopes, explicitHint);
        if (hit?.scopeId) return hit.scopeId;
      }
      if (state.selectedScopeId && scopes.some((s) => s.scopeId === state.selectedScopeId)) {
        return state.selectedScopeId;
      }
      const pageHints = collectPageWorkspaceHints(getDoc(), getWin());
      for (const h of pageHints) {
        const hit = matchScopeByHint(scopes, h);
        if (hit?.scopeId) return hit.scopeId;
      }
      const sorted = sortScopes(scopes);
      const nonEmpty = sorted.find((s) => (Number(s.docCount) || 0) > 0 || (Number(s.totalBytes) || 0) > 0);
      return (nonEmpty || sorted[0])?.scopeId || '';
    }

    function syncCfgDraftFromConfig(cfg) {
      const c = cfg && typeof cfg === 'object' ? cfg : {};
      state.cfgDraft = {
        idleMinutes: Number(c.idleMinutes ?? 2),
        minUserMessages: Number(c.minUserMessages ?? 4),
        dreamEveryRollouts: Number(c.dreamEveryRollouts ?? 5),
        memoryMdMaxLines: Number(c.memoryMdMaxLines ?? 150),
        recallTopK: Number(c.recallTopK ?? 3),
        workerModel: String(c.workerModel ?? 'gemini-4-hydrogen-xhigh'),
      };
      state.cfgDirty = false;
    }

    async function loadOverview(explicitHint) {
      const seq = ++overviewSeq;
      state.loadingOverview = true;
      renderModalSync();

      const res = await callApi('GET', '/api/overview');
      if (seq !== overviewSeq || destroyed) return;
      state.loadingOverview = false;

      if (!res.ok || !res.data) {
        state.offline = Boolean(res.offline);
        state.errorMsg = res.error || getCopy().offlineTitle;
        renderModalSync();
        return;
      }

      state.offline = false;
      state.errorMsg = '';
      const d = res.data;
      state.overview = {
        config: d.config && typeof d.config === 'object' ? d.config : {},
        daemonState: d.daemonState && typeof d.daemonState === 'object' ? d.daemonState : {},
        scopes: sortScopes(Array.isArray(d.scopes) ? d.scopes : []),
        jobs: Array.isArray(d.jobs) ? d.jobs : [],
        recentThreads: Array.isArray(d.recentThreads) ? d.recentThreads : [],
      };
      if (!state.cfgDirty || !state.cfgDraft) {
        syncCfgDraftFromConfig(state.overview.config);
      }

      const hintToUse = explicitHint || state.pendingScopeHint || '';
      state.pendingScopeHint = '';
      const targetScopeId = chooseInitialScope(state.overview.scopes, hintToUse);

      if (targetScopeId && (targetScopeId !== state.selectedScopeId || !state.scopeData)) {
        state.selectedScopeId = targetScopeId;
        renderModalSync();
        await loadScope(targetScopeId);
      } else {
        renderModalSync();
      }
    }

    async function loadScope(scopeId) {
      if (!scopeId) {
        state.scopeData = null;
        renderModalSync();
        return;
      }
      const seq = ++scopeSeq;
      state.selectedScopeId = scopeId;
      state.loadingScope = true;
      clearConfirmDelete();
      renderModalSync();

      const res = await callApi('GET', '/api/scope', { query: { id: scopeId } });
      if (seq !== scopeSeq || destroyed) return;
      state.loadingScope = false;

      if (!res.ok || !res.data) {
        state.offline = Boolean(res.offline);
        state.errorMsg = res.error || getCopy().offlineTitle;
        renderModalSync();
        return;
      }

      state.offline = false;
      state.errorMsg = '';
      state.scopeData = res.data;
      renderModalSync();

      if (state.activeTab === 'search' && state.search.query.trim().length >= 2 && state.search.scopeMode === 'current') {
        triggerSearchNow();
      }
    }

    function draftKey(scopeId, relPath) {
      return `${scopeId}::${String(relPath || '').toLowerCase()}`;
    }

    function findScopeDoc(relPath) {
      const docs = state.scopeData?.docs;
      if (!Array.isArray(docs)) return null;
      const target = String(relPath || '').toLowerCase();
      return docs.find((d) => String(d.relPath || '').toLowerCase() === target) || null;
    }

    function getEditableDocBaseline(docObj) {
      if (!docObj) return '';
      if (typeof docObj.raw === 'string') return docObj.raw;
      if (typeof docObj.body === 'string') return docObj.body;
      return '';
    }

    async function saveDocContent(scopeId, relPath, content, toastKey) {
      if (!scopeId || !relPath) return;
      const t = getCopy();
      state.busyAction = `save:${relPath}`;
      renderActiveTabBody();

      const res = await callApi('POST', '/api/doc/save', {
        body: { scopeId, relPath, content },
      });
      if (destroyed) return;
      state.busyAction = '';

      if (!res.ok) {
        state.offline = Boolean(res.offline);
        setToast(toastKey || relPath, res.error || t.offlineTitle, 'err');
        renderModalSync();
        return;
      }

      state.drafts.delete(draftKey(scopeId, relPath));
      setToast(toastKey || relPath, t.saved, 'ok');
      await Promise.all([loadScope(scopeId), refreshOverviewQuiet()]);
    }

    async function deleteDocRelPath(scopeId, relPath) {
      if (!scopeId || !relPath) return;
      state.busyAction = `del:${relPath}`;
      renderActiveTabBody();

      const res = await callApi('POST', '/api/doc/delete', {
        body: { scopeId, relPath },
      });
      if (destroyed) return;
      state.busyAction = '';

      if (!res.ok) {
        state.offline = Boolean(res.offline);
        state.errorMsg = res.error || getCopy().offlineTitle;
        renderModalSync();
        return;
      }

      state.drafts.delete(draftKey(scopeId, relPath));
      if (state.expandedTopicRel === relPath) state.expandedTopicRel = '';
      if (state.expandedRolloutRel === relPath) state.expandedRolloutRel = '';
      await Promise.all([loadScope(scopeId), refreshOverviewQuiet()]);
    }

    async function submitNewFact() {
      const t = getCopy();
      const scopeId = state.selectedScopeId;
      const fact = state.factDraft.fact.trim();
      if (!scopeId || fact.length < 3) return;

      state.busyAction = 'save-fact';
      renderActiveTabBody();

      const res = await callApi('POST', '/api/save-fact', {
        body: {
          scopeId,
          fact,
          type: MEMORY_TYPES.includes(state.factDraft.type) ? state.factDraft.type : 'project',
          title: state.factDraft.title.trim(),
          topic: state.factDraft.topic.trim(),
          why: state.factDraft.why.trim(),
        },
      });
      if (destroyed) return;
      state.busyAction = '';

      if (!res.ok) {
        state.offline = Boolean(res.offline);
        setToast('fact-form', res.error || t.offlineTitle, 'err');
        renderModalSync();
        return;
      }

      state.factDraft = { fact: '', type: 'project', title: '', topic: '', why: '' };
      state.showFactForm = false;
      setToast('topics-top', t.saved, 'ok');
      await Promise.all([loadScope(scopeId), refreshOverviewQuiet()]);
    }

    async function triggerDaemonJob(action, scopeId, toastKey) {
      const t = getCopy();
      state.busyAction = `job:${action}`;
      renderModalSync();

      const body = { action };
      if (scopeId) body.scopeId = scopeId;
      const res = await callApi('POST', '/api/job/trigger', { body });
      if (destroyed) return;
      state.busyAction = '';

      if (!res.ok) {
        state.offline = Boolean(res.offline);
        setToast(toastKey || 'daemon-act', res.error || t.offlineTitle, 'err');
        renderModalSync();
        return;
      }

      setToast(toastKey || 'daemon-act', action === 'dream_now' ? t.dreamQueued : t.actionDone, 'ok');
      await refreshOverviewQuiet();
      if (destroyed) return;
      if (action === 'reindex_all' && state.selectedScopeId) {
        await loadScope(state.selectedScopeId);
      }
    }

    async function patchDaemonConfig(patchObj, toastKey) {
      const t = getCopy();
      state.busyAction = 'cfg-save';
      renderModalSync();

      const res = await callApi('POST', '/api/config', { body: { patch: patchObj } });
      if (destroyed) return;
      state.busyAction = '';

      if (!res.ok) {
        state.offline = Boolean(res.offline);
        setToast(toastKey || 'daemon-cfg', res.error || t.offlineTitle, 'err');
        renderModalSync();
        return;
      }

      if (res.data?.config) {
        state.overview.config = res.data.config;
        syncCfgDraftFromConfig(res.data.config);
      }
      setToast(toastKey || 'daemon-cfg', t.applied, 'ok');
      await refreshOverviewQuiet();
    }

    async function refreshOverviewQuiet() {
      const res = await callApi('GET', '/api/overview');
      if (!res.ok || !res.data || destroyed) return;
      state.offline = false;
      state.errorMsg = '';
      state.overview = {
        config: res.data.config && typeof res.data.config === 'object' ? res.data.config : state.overview.config,
        daemonState:
          res.data.daemonState && typeof res.data.daemonState === 'object'
            ? res.data.daemonState
            : state.overview.daemonState,
        scopes: sortScopes(Array.isArray(res.data.scopes) ? res.data.scopes : []),
        jobs: Array.isArray(res.data.jobs) ? res.data.jobs : [],
        recentThreads: Array.isArray(res.data.recentThreads) ? res.data.recentThreads : [],
      };
      if (!state.cfgDirty) syncCfgDraftFromConfig(state.overview.config);
      renderModalSync();
    }

    function scheduleSearch() {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchTimer = 0;
        triggerSearchNow();
      }, SEARCH_DEBOUNCE_MS);
    }

    async function triggerSearchNow() {
      const q = state.search.query.trim();
      if (q.length < 2) {
        searchSeq++;
        state.search.loading = false;
        state.search.searched = false;
        state.search.memoryHits = [];
        state.search.chatHits = [];
        if (domRefs?.searchResultsBox) renderSearchResultsInto(domRefs.searchResultsBox);
        return;
      }

      const seq = ++searchSeq;
      state.search.loading = true;
      if (domRefs?.searchResultsBox) renderSearchResultsInto(domRefs.searchResultsBox);

      const queryParams = {
        q,
        includeArchive: 1,
        includePastChats: state.search.includePastChats ? 1 : 0,
        limit: 20,
      };
      if (state.search.scopeMode === 'current' && state.selectedScopeId) {
        queryParams.scopeId = state.selectedScopeId;
      }

      const res = await callApi('GET', '/api/search', { query: queryParams });
      if (seq !== searchSeq || destroyed) return;
      state.search.loading = false;
      state.search.searched = true;

      if (!res.ok || !res.data) {
        state.offline = Boolean(res.offline);
        state.errorMsg = res.error || getCopy().offlineTitle;
        state.search.memoryHits = [];
        state.search.chatHits = [];
        renderModalSync();
        return;
      }

      state.offline = false;
      state.search.memoryHits = Array.isArray(res.data.memoryHits) ? res.data.memoryHits : [];
      state.search.chatHits = Array.isArray(res.data.chatHits) ? res.data.chatHits : [];
      if (domRefs?.searchResultsBox) renderSearchResultsInto(domRefs.searchResultsBox);
    }

    // --- Part 3: Modal DOM Construction & Updates ---

    function buildModalSkeleton() {
      const doc = getDoc();
      const t = getCopy();

      const overlay = mk('div');
      overlay.id = MODAL_ID;
      overlay.setAttribute('translate', 'no');
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) close();
      });

      const shell = mk('div', 'ag-mem-shell');
      shell.setAttribute('role', 'dialog');
      shell.setAttribute('aria-modal', 'true');
      shell.setAttribute('aria-label', t.memory);
      overlay.appendChild(shell);

      // Left Rail
      const rail = mk('aside', 'ag-mem-rail');
      const railHead = mk('div', 'ag-mem-rail-head');
      railHead.appendChild(createLayersIcon(doc, 16));
      const railTitle = mk('span', 'ag-mem-rail-title', t.memory);
      const scopeCountPill = mk('span', 'ag-mem-pill', '0');
      railHead.appendChild(railTitle);
      railHead.appendChild(scopeCountPill);
      rail.appendChild(railHead);

      const railSearchWrap = mk('div', 'ag-mem-rail-search');
      const filterInput = mk('input', 'ag-mem-input');
      filterInput.type = 'search';
      filterInput.placeholder = t.filterProjects;
      filterInput.value = state.scopeFilter;
      filterInput.addEventListener('input', () => {
        state.scopeFilter = filterInput.value;
        renderScopeList();
      });
      railSearchWrap.appendChild(filterInput);
      rail.appendChild(railSearchWrap);

      const scopeList = mk('div', 'ag-mem-scope-list');
      scopeList.setAttribute('role', 'listbox');
      rail.appendChild(scopeList);

      // Right Main Pane
      const main = mk('section', 'ag-mem-main');

      const topbar = mk('header', 'ag-mem-topbar');
      const topMeta = mk('div', 'ag-mem-top-meta');
      const projTitle = mk('h2', 'ag-mem-proj-title', t.noScopeSelected);
      const projCwd = mk('div', 'ag-mem-proj-cwd ag-mem-mono');
      topMeta.appendChild(projTitle);
      topMeta.appendChild(projCwd);

      const topActions = mk('div', 'ag-mem-top-actions');
      const topToast = mk('span', 'ag-mem-toast');
      topToast.hidden = true;
      const dreamTopBtn = mk('button', 'ag-mem-btn', t.dreamNow);
      dreamTopBtn.type = 'button';
      dreamTopBtn.addEventListener('click', () => {
        if (state.selectedScopeId) {
          triggerDaemonJob('dream_now', state.selectedScopeId, 'top-dream');
        }
      });

      const closeBtn = mk('button', 'ag-mem-close-btn');
      closeBtn.type = 'button';
      closeBtn.title = t.close;
      closeBtn.setAttribute('aria-label', t.close);
      closeBtn.appendChild(createCloseIcon(doc));
      closeBtn.addEventListener('click', () => close());

      topActions.appendChild(topToast);
      topActions.appendChild(dreamTopBtn);
      topActions.appendChild(closeBtn);
      topbar.appendChild(topMeta);
      topbar.appendChild(topActions);
      main.appendChild(topbar);

      // Segmented Tab Strip
      const tabStrip = mk('div', 'ag-mem-tabs');
      tabStrip.setAttribute('role', 'tablist');
      tabStrip.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const idx = VALID_TABS.indexOf(state.activeTab);
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        const nextTab = VALID_TABS[(idx + delta + VALID_TABS.length) % VALID_TABS.length];
        switchTab(nextTab, true);
      });
      main.appendChild(tabStrip);

      // Offline Banner
      const banner = mk('div', 'ag-mem-banner');
      banner.hidden = true;
      const bannerTxt = mk('span');
      const retryBtn = mk('button', 'ag-mem-btn', t.retry);
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => {
        loadOverview(state.selectedScopeId);
      });
      banner.appendChild(bannerTxt);
      banner.appendChild(retryBtn);
      main.appendChild(banner);

      const body = mk('div', 'ag-mem-body');
      main.appendChild(body);

      shell.appendChild(rail);
      shell.appendChild(main);

      domRefs = {
        overlay,
        railTitle,
        scopeCountPill,
        filterInput,
        scopeList,
        projTitle,
        projCwd,
        topToast,
        dreamTopBtn,
        closeBtn,
        tabStrip,
        banner,
        bannerTxt,
        retryBtn,
        body,
        renderedTab: '',
        renderedScopeKey: '',
        searchInput: null,
        searchResultsBox: null,
      };

      return overlay;
    }

    function switchTab(tabId, focusTabBtn) {
      const next = normalizeTab(tabId);
      if (state.activeTab === next && domRefs?.renderedTab === next) return;
      state.activeTab = next;
      clearConfirmDelete();
      renderTabStrip();
      renderActiveTabBody();
      if (focusTabBtn && domRefs?.tabStrip) {
        const btn = domRefs.tabStrip.querySelector(`[data-tab="${next}"]`);
        btn?.focus?.();
      }
      if (next === 'search') {
        if (state.search.query.trim().length >= 2 && !state.search.searched) {
          triggerSearchNow();
        }
        setTimeout(() => domRefs?.searchInput?.focus?.(), 0);
      }
    }

    function renderFullModalChrome() {
      if (!modalEl || !domRefs) return;
      const t = getCopy();
      domRefs.overlay.setAttribute('aria-label', t.memory);
      domRefs.railTitle.textContent = t.memory;
      domRefs.filterInput.placeholder = t.filterProjects;
      domRefs.dreamTopBtn.textContent = t.dreamNow;
      domRefs.closeBtn.title = t.close;
      domRefs.closeBtn.setAttribute('aria-label', t.close);
      domRefs.retryBtn.textContent = t.retry;
      domRefs.renderedTab = '';
      renderModalSync();
    }

    function renderScopeList() {
      if (!domRefs) return;
      const t = getCopy();
      const allScopes = state.overview.scopes || [];
      domRefs.scopeCountPill.textContent = String(allScopes.length);

      const q = state.scopeFilter.trim().toLowerCase();
      const filtered = q
        ? allScopes.filter(
            (s) =>
              String(s.title || '').toLowerCase().includes(q) ||
              String(s.scopeId || '').toLowerCase().includes(q) ||
              String(s.cwd || '').toLowerCase().includes(q)
          )
        : allScopes;

      clearNode(domRefs.scopeList);
      if (!filtered.length) {
        domRefs.scopeList.appendChild(mk('div', 'ag-mem-empty', state.loadingOverview ? t.loading : t.noProjects));
        return;
      }

      let activeEl = null;
      for (const sc of filtered) {
        const btn = mk('button', 'ag-mem-scope-item');
        btn.type = 'button';
        btn.setAttribute('role', 'option');
        const isAct = sc.scopeId === state.selectedScopeId;
        btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
        if (isAct) {
          btn.setAttribute('data-active', '1');
          activeEl = btn;
        }
        btn.title = sc.cwd ? `${sc.title || sc.scopeId}\n${sc.cwd}` : sc.title || sc.scopeId;

        const nameSpan = mk('span', 'ag-mem-scope-name', sc.title || sc.scopeId);
        const cntSpan = mk('span', 'ag-mem-scope-cnt', String(Number(sc.docCount) || 0));
        btn.appendChild(nameSpan);
        btn.appendChild(cntSpan);

        btn.addEventListener('click', () => {
          if (state.selectedScopeId !== sc.scopeId) {
            loadScope(sc.scopeId);
          }
        });
        domRefs.scopeList.appendChild(btn);
      }

      if (activeEl && typeof activeEl.scrollIntoView === 'function') {
        try {
          activeEl.scrollIntoView({ block: 'nearest' });
        } catch {}
      }
    }

    function renderRailFooterAndBanner() {
      if (!domRefs) return;
      const t = getCopy();

      if (state.offline || state.errorMsg) {
        domRefs.banner.hidden = false;
        domRefs.bannerTxt.textContent = state.errorMsg || t.offlineTitle;
      } else {
        domRefs.banner.hidden = true;
      }
    }

    function renderTopbar() {
      if (!domRefs) return;
      const t = getCopy();
      const activeScopeObj =
        (state.overview.scopes || []).find((s) => s.scopeId === state.selectedScopeId) || null;
      const title =
        state.scopeData?.meta?.title || activeScopeObj?.title || state.selectedScopeId || t.noScopeSelected;
      const fullCwd = state.scopeData?.meta?.cwd || activeScopeObj?.cwd || '';

      domRefs.projTitle.textContent = title;
      domRefs.projCwd.textContent = fullCwd ? truncateMiddlePath(fullCwd, 62) : state.selectedScopeId || '';
      domRefs.projCwd.title = fullCwd || state.selectedScopeId || '';

      domRefs.dreamTopBtn.disabled =
        !state.selectedScopeId || state.offline || state.busyAction === 'job:dream_now';

      const topToastObj = state.toasts.get('top-dream');
      if (topToastObj) {
        domRefs.topToast.hidden = false;
        domRefs.topToast.textContent = topToastObj.text;
        domRefs.topToast.setAttribute('data-kind', topToastObj.kind);
      } else {
        domRefs.topToast.hidden = true;
      }
    }

    function renderTabStrip() {
      if (!domRefs) return;
      const t = getCopy();
      const docs = Array.isArray(state.scopeData?.docs) ? state.scopeData.docs : [];
      const topicCnt = docs.filter((d) => d && d.tier === 'topic').length;
      const rolloutCnt = docs.filter((d) => d && d.tier === 'rollout').length;

      const tabsMeta = [
        { id: 'core', label: t.tabCore, count: 0 },
        { id: 'topics', label: t.tabTopics, count: topicCnt },
        { id: 'sessions', label: t.tabSessions, count: rolloutCnt },
        { id: 'search', label: t.tabSearch, count: 0 },
        { id: 'daemon', label: t.tabDaemon, count: 0 },
      ];

      clearNode(domRefs.tabStrip);
      for (const tm of tabsMeta) {
        const btn = mk('button', 'ag-mem-tab');
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('data-tab', tm.id);
        const sel = state.activeTab === tm.id;
        btn.setAttribute('aria-selected', sel ? 'true' : 'false');
        btn.tabIndex = sel ? 0 : -1;
        btn.appendChild(mk('span', '', tm.label));
        if (tm.count > 0) {
          btn.appendChild(mk('span', 'ag-mem-tab-cnt', String(tm.count)));
        }
        btn.addEventListener('click', () => switchTab(tm.id, false));
        domRefs.tabStrip.appendChild(btn);
      }
    }

    function renderModalSync() {
      if (!modalEl || !domRefs) return;
      renderScopeList();
      renderRailFooterAndBanner();
      renderTopbar();
      renderTabStrip();
      renderActiveTabBody();
    }

    function appendToastIfAny(parent, key) {
      const info = state.toasts.get(key);
      if (!info) return;
      const sp = mk('span', 'ag-mem-toast', info.text);
      sp.setAttribute('data-kind', info.kind);
      parent.appendChild(sp);
    }

    function updateLineMeterNode(meterEl, textVal) {
      const maxLines = Math.max(1, Number(state.overview.config?.memoryMdMaxLines) || 150);
      const amberAt = maxLines === 150 ? 140 : Math.max(1, maxLines - 10);
      const lines = countLines(textVal);
      meterEl.textContent = `${lines} / ${maxLines}`;
      if (lines > maxLines) meterEl.setAttribute('data-warn', 'red');
      else if (lines >= amberAt) meterEl.setAttribute('data-warn', 'amber');
      else meterEl.removeAttribute('data-warn');
    }

    // --- Safe Markdown Renderer for Core Summary & MEMORY.md ---
    function appendInlineMd(parent, rawText, onLinkClick) {
      const doc = getDoc();
      const s = String(rawText || '');
      const tokenRe = /\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*/g;
      let last = 0;
      let m;
      while ((m = tokenRe.exec(s)) !== null) {
        if (m.index > last) parent.appendChild(doc.createTextNode(s.slice(last, m.index)));
        if (m[1] !== undefined && m[2] !== undefined) {
          const rawLabel = m[1];
          const href = m[2];
          const cleanLabel = rawLabel.includes('/') ? rawLabel.split('/').pop().replace(/\.md$/i, '') : rawLabel;
          const btn = mk('button', 'ag-mem-md-link', cleanLabel);
          btn.type = 'button';
          btn.title = href;
          btn.addEventListener('click', () => {
            if (typeof onLinkClick === 'function') onLinkClick(href);
          });
          parent.appendChild(btn);
        } else if (m[3] !== undefined) {
          parent.appendChild(mk('code', 'ag-mem-md-code ag-mem-mono', m[3]));
        } else if (m[4] !== undefined) {
          const strongEl = mk('strong', 'ag-mem-md-strong');
          appendInlineMd(strongEl, m[4], onLinkClick);
          parent.appendChild(strongEl);
        }
        last = tokenRe.lastIndex;
      }
      if (last < s.length) parent.appendChild(doc.createTextNode(s.slice(last)));
    }

    function renderMarkdownInto(parent, rawText, onLinkClick) {
      const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
      let ul = null;
      const flushList = () => {
        if (ul) {
          parent.appendChild(ul);
          ul = null;
        }
      };
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) {
          flushList();
          continue;
        }
        const hm = /^(#{1,3})\s+(.+)$/.exec(line);
        if (hm) {
          flushList();
          const hEl = mk('div', hm[1].length === 1 ? 'ag-mem-md-h1' : 'ag-mem-md-h2');
          appendInlineMd(hEl, hm[2], onLinkClick);
          parent.appendChild(hEl);
          continue;
        }
        const bm = /^[-*]\s+(.+)$/.exec(line);
        if (bm) {
          if (!ul) ul = mk('ul', 'ag-mem-md-list');
          const li = mk('li', 'ag-mem-md-li');
          appendInlineMd(li, bm[1], onLinkClick);
          ul.appendChild(li);
          continue;
        }
        flushList();
        const p = mk('p', 'ag-mem-md-p');
        appendInlineMd(p, line, onLinkClick);
        parent.appendChild(p);
      }
      flushList();
    }

    function openRelPathFromCore(href) {
      const norm = String(href || '').replace(/\\/g, '/').replace(/^memory:\/\/root\//i, '').trim();
      if (!norm) return;
      const docs = Array.isArray(state.scopeData?.docs) ? state.scopeData.docs : [];
      const hit = docs.find((d) => {
        const rp = String(d?.relPath || '').replace(/\\/g, '/');
        return rp === norm || rp.endsWith('/' + norm) || norm.endsWith('/' + rp);
      });
      if (!hit) return;
      if (hit.tier === 'topic') {
        state.expandedTopicRel = hit.relPath;
        switchTab('topics', false);
      } else if (hit.tier === 'archive') {
        state.archiveOpen = true;
        state.expandedArchiveRel = hit.relPath;
        switchTab('topics', false);
      } else if (hit.tier === 'rollout') {
        state.expandedRolloutRel = hit.relPath;
        switchTab('sessions', false);
      }
    }

    // --- Tab 1: Core ---
    function renderCoreTab(container) {
      const t = getCopy();
      const scopeId = state.selectedScopeId;
      if (!scopeId) {
        container.appendChild(mk('div', 'ag-mem-empty', t.noScopeSelected));
        return;
      }
      if (state.loadingScope && (!state.scopeData || state.scopeData.scopeId !== scopeId)) {
        container.appendChild(mk('div', 'ag-mem-empty', t.loading));
        return;
      }

      const summaryDoc = findScopeDoc('memory_summary.md');
      const summaryBody = String(summaryDoc?.body || summaryDoc?.raw || '').trim();
      if (summaryBody) {
        const sumCard = mk('div', 'ag-mem-card');
        const sumHead = mk('div', 'ag-mem-card-head');
        const sumLeft = mk('div', 'ag-mem-card-head-left');
        sumLeft.appendChild(mk('span', 'ag-mem-card-title', t.summaryTitle));
        sumLeft.appendChild(mk('span', 'ag-mem-badge ag-mem-mono', 'memory_summary.md'));
        sumHead.appendChild(sumLeft);
        sumCard.appendChild(sumHead);
        const sumWrap = mk('div', 'ag-mem-summary-body');
        renderMarkdownInto(sumWrap, summaryBody, openRelPathFromCore);
        sumCard.appendChild(sumWrap);
        container.appendChild(sumCard);
      }

      const memDoc = findScopeDoc('MEMORY.md');
      const baseline = getEditableDocBaseline(memDoc);
      const dKey = draftKey(scopeId, 'MEMORY.md');
      const currentVal = state.drafts.has(dKey) ? state.drafts.get(dKey) : baseline;
      const isEditing = Boolean(state.editingMemoryMd) || !currentVal.trim();

      const card = mk('div', 'ag-mem-card');
      const head = mk('div', 'ag-mem-card-head');
      const left = mk('div', 'ag-mem-card-head-left');
      left.appendChild(mk('span', 'ag-mem-card-title ag-mem-mono', 'MEMORY.md'));

      const right = mk('div', 'ag-mem-card-head-right');
      appendToastIfAny(right, 'core-memory');

      const meter = mk('span', 'ag-mem-meter ag-mem-mono');
      updateLineMeterNode(meter, currentVal);
      right.appendChild(meter);

      const modeBtn = mk('button', 'ag-mem-btn', isEditing ? (state.lang === 'ru' ? 'Готово' : 'Preview') : (state.lang === 'ru' ? 'Править' : 'Edit'));
      modeBtn.type = 'button';
      modeBtn.addEventListener('click', () => {
        state.editingMemoryMd = !isEditing;
        renderActiveTabBody();
      });
      right.appendChild(modeBtn);

      if (isEditing) {
        const isSaving = state.busyAction === 'save:MEMORY.md';
        const saveBtn = mk('button', 'ag-mem-btn ag-mem-btn-primary', isSaving ? t.saving : t.save);
        saveBtn.type = 'button';
        saveBtn.disabled = isSaving || currentVal === baseline || !currentVal.trim();

        const editor = mk('textarea', 'ag-mem-editor ag-mem-mono');
        editor.spellcheck = false;
        editor.placeholder = t.memoryPlaceholder;
        editor.value = currentVal;

        editor.addEventListener('input', () => {
          const val = editor.value;
          if (val === baseline) state.drafts.delete(dKey);
          else state.drafts.set(dKey, val);
          updateLineMeterNode(meter, val);
          saveBtn.disabled = state.busyAction === 'save:MEMORY.md' || val === baseline || !val.trim();
        });

        editor.addEventListener('keydown', (e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
            e.preventDefault();
            if (!saveBtn.disabled) saveDocContent(scopeId, 'MEMORY.md', editor.value, 'core-memory');
          }
        });

        saveBtn.addEventListener('click', () => {
          if (!saveBtn.disabled) saveDocContent(scopeId, 'MEMORY.md', editor.value, 'core-memory');
        });

        right.appendChild(saveBtn);
        head.appendChild(left);
        head.appendChild(right);
        card.appendChild(head);
        card.appendChild(editor);
      } else {
        head.appendChild(left);
        head.appendChild(right);
        card.appendChild(head);
        const viewWrap = mk('div', 'ag-mem-md-view');
        renderMarkdownInto(viewWrap, currentVal, openRelPathFromCore);
        card.appendChild(viewWrap);
      }
      container.appendChild(card);
    }

    // --- Tab 2: Topics ---
    function renderTopicsTab(container) {
      const t = getCopy();
      const scopeId = state.selectedScopeId;
      if (!scopeId) {
        container.appendChild(mk('div', 'ag-mem-empty', t.noScopeSelected));
        return;
      }
      if (state.loadingScope && (!state.scopeData || state.scopeData.scopeId !== scopeId)) {
        container.appendChild(mk('div', 'ag-mem-empty', t.loading));
        return;
      }

      const docs = Array.isArray(state.scopeData?.docs) ? state.scopeData.docs : [];
      const topicDocs = docs.filter((d) => d && d.tier === 'topic');
      const archiveDocs = docs.filter((d) => d && d.tier === 'archive');

      const secBar = mk('div', 'ag-mem-sec-bar');
      const secLeft = mk('div', 'ag-mem-card-head-left');
      secLeft.appendChild(mk('span', 'ag-mem-sec-label', `${t.topicsHeader} (${topicDocs.length})`));
      appendToastIfAny(secLeft, 'topics-top');

      const toggleFormBtn = mk('button', 'ag-mem-btn', state.showFactForm ? t.closeFactBtn : t.addFactBtn);
      toggleFormBtn.type = 'button';
      toggleFormBtn.addEventListener('click', () => {
        state.showFactForm = !state.showFactForm;
        renderActiveTabBody();
      });
      secBar.appendChild(secLeft);
      secBar.appendChild(toggleFormBtn);
      container.appendChild(secBar);

      if (state.showFactForm) {
        const form = mk('div', 'ag-mem-fact-form');
        const factTa = mk('textarea', 'ag-mem-fact-textarea');
        factTa.placeholder = t.factPlaceholder;
        factTa.value = state.factDraft.fact;

        const grid = mk('div', 'ag-mem-fact-grid');
        const typeSelect = mk('select', 'ag-mem-select');
        for (const mt of MEMORY_TYPES) {
          const opt = mk('option', '', mt);
          opt.value = mt;
          if (state.factDraft.type === mt) opt.selected = true;
          typeSelect.appendChild(opt);
        }
        typeSelect.addEventListener('change', () => {
          state.factDraft.type = typeSelect.value;
        });

        const titleIn = mk('input', 'ag-mem-input');
        titleIn.type = 'text';
        titleIn.placeholder = t.titlePlaceholder;
        titleIn.value = state.factDraft.title;
        titleIn.addEventListener('input', () => {
          state.factDraft.title = titleIn.value;
        });

        const topicIn = mk('input', 'ag-mem-input ag-mem-mono');
        topicIn.type = 'text';
        topicIn.placeholder = t.topicPlaceholder;
        topicIn.value = state.factDraft.topic;
        topicIn.addEventListener('input', () => {
          state.factDraft.topic = topicIn.value;
        });

        grid.appendChild(typeSelect);
        grid.appendChild(titleIn);
        grid.appendChild(topicIn);

        const foot = mk('div', 'ag-mem-fact-foot');
        const whyIn = mk('input', 'ag-mem-input');
        whyIn.type = 'text';
        whyIn.placeholder = t.whyPlaceholder;
        whyIn.value = state.factDraft.why;
        whyIn.addEventListener('input', () => {
          state.factDraft.why = whyIn.value;
        });

        const footBtns = mk('div', 'ag-mem-card-head-right');
        appendToastIfAny(footBtns, 'fact-form');

        const isSubmitting = state.busyAction === 'save-fact';
        const submitBtn = mk('button', 'ag-mem-btn ag-mem-btn-primary', isSubmitting ? t.saving : t.saveFact);
        submitBtn.type = 'button';
        submitBtn.disabled = isSubmitting || state.factDraft.fact.trim().length < 3;

        factTa.addEventListener('input', () => {
          state.factDraft.fact = factTa.value;
          submitBtn.disabled = state.busyAction === 'save-fact' || factTa.value.trim().length < 3;
        });

        submitBtn.addEventListener('click', () => submitNewFact());
        footBtns.appendChild(submitBtn);
        foot.appendChild(whyIn);
        foot.appendChild(footBtns);

        form.appendChild(factTa);
        form.appendChild(grid);
        form.appendChild(foot);
        container.appendChild(form);
      }

      if (!topicDocs.length) {
        container.appendChild(mk('div', 'ag-mem-empty', t.noTopics));
      } else {
        const list = mk('div', 'ag-mem-list');
        for (const docObj of topicDocs) {
          const isExp = state.expandedTopicRel === docObj.relPath;
          const card = mk('div', 'ag-mem-item-card');

          const rowBtn = mk('button', 'ag-mem-item-row');
          rowBtn.type = 'button';
          rowBtn.setAttribute('aria-expanded', isExp ? 'true' : 'false');

          const mainCol = mk('div', 'ag-mem-item-main');
          const topLine = mk('div', 'ag-mem-item-top');
          topLine.appendChild(mk('span', 'ag-mem-badge', docObj.docType || 'project'));
          topLine.appendChild(mk('span', 'ag-mem-item-title', docObj.title || docObj.relPath));
          topLine.appendChild(mk('span', 'ag-mem-item-path ag-mem-mono', docObj.relPath));
          mainCol.appendChild(topLine);

          if (docObj.description) {
            mainCol.appendChild(mk('div', 'ag-mem-item-desc', docObj.description));
          }
          rowBtn.appendChild(mainCol);
          rowBtn.appendChild(mk('span', 'ag-mem-item-path ag-mem-mono', formatBytes(docObj.size)));

          rowBtn.addEventListener('click', () => {
            clearConfirmDelete();
            state.expandedTopicRel = isExp ? '' : docObj.relPath;
            renderActiveTabBody();
          });
          card.appendChild(rowBtn);

          if (isExp) {
            const expWrap = mk('div', 'ag-mem-item-expand');
            const baseline = getEditableDocBaseline(docObj);
            const dKey = draftKey(scopeId, docObj.relPath);
            const curVal = state.drafts.has(dKey) ? state.drafts.get(dKey) : baseline;

            const ta = mk('textarea', 'ag-mem-editor ag-mem-editor-sm ag-mem-mono');
            ta.spellcheck = false;
            ta.value = curVal;

            const actions = mk('div', 'ag-mem-item-actions');
            const confirmKey = `topic:${docObj.relPath}`;
            const isConfirming = state.confirmDeleteKey === confirmKey;
            const delBtn = mk(
              'button',
              'ag-mem-btn ag-mem-btn-danger',
              isConfirming ? t.confirmDelete : t.delete
            );
            delBtn.type = 'button';
            if (isConfirming) delBtn.setAttribute('data-confirm', '1');
            delBtn.disabled = state.busyAction === `del:${docObj.relPath}`;
            delBtn.addEventListener('click', () => {
              armOrRunDelete(confirmKey, () => deleteDocRelPath(scopeId, docObj.relPath));
            });

            const rightAct = mk('div', 'ag-mem-card-head-right');
            const toastKey = `topic-save:${docObj.relPath}`;
            appendToastIfAny(rightAct, toastKey);

            const isSaving = state.busyAction === `save:${docObj.relPath}`;
            const saveBtn = mk('button', 'ag-mem-btn ag-mem-btn-primary', isSaving ? t.saving : t.save);
            saveBtn.type = 'button';
            saveBtn.disabled = isSaving || curVal === baseline;

            ta.addEventListener('input', () => {
              const v = ta.value;
              if (v === baseline) state.drafts.delete(dKey);
              else state.drafts.set(dKey, v);
              saveBtn.disabled = state.busyAction === `save:${docObj.relPath}` || v === baseline;
            });
            ta.addEventListener('keydown', (e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                if (!saveBtn.disabled) saveDocContent(scopeId, docObj.relPath, ta.value, toastKey);
              }
            });
            saveBtn.addEventListener('click', () => {
              if (!saveBtn.disabled) saveDocContent(scopeId, docObj.relPath, ta.value, toastKey);
            });

            rightAct.appendChild(saveBtn);
            actions.appendChild(delBtn);
            actions.appendChild(rightAct);
            expWrap.appendChild(ta);
            expWrap.appendChild(actions);
            card.appendChild(expWrap);
          }

          list.appendChild(card);
        }
        container.appendChild(list);
      }

      if (archiveDocs.length > 0) {
        const details = mk('details', 'ag-mem-archive');
        if (state.archiveDetailsOpen) details.open = true;
        details.addEventListener('toggle', () => {
          state.archiveDetailsOpen = details.open;
        });
        const summary = mk('summary', '', t.archiveSummary(archiveDocs.length));
        details.appendChild(summary);

        const archList = mk('div', 'ag-mem-archive-list');
        for (const archDoc of archiveDocs) {
          const isOpen = state.expandedArchiveRel === archDoc.relPath;
          const itemCard = mk('div', 'ag-mem-item-card');
          const btn = mk('button', 'ag-mem-item-row');
          btn.type = 'button';
          const mainCol = mk('div', 'ag-mem-item-main');
          const topLine = mk('div', 'ag-mem-item-top');
          topLine.appendChild(mk('span', 'ag-mem-item-title', archDoc.title || archDoc.relPath));
          topLine.appendChild(mk('span', 'ag-mem-item-path ag-mem-mono', archDoc.relPath));
          mainCol.appendChild(topLine);
          btn.appendChild(mainCol);
          btn.appendChild(mk('span', 'ag-mem-item-path ag-mem-mono', formatBytes(archDoc.size)));
          btn.addEventListener('click', () => {
            state.expandedArchiveRel = isOpen ? '' : archDoc.relPath;
            renderActiveTabBody();
          });
          itemCard.appendChild(btn);

          if (isOpen) {
            const pre = mk('pre', 'ag-mem-preview ag-mem-mono', archDoc.body || archDoc.raw || '');
            itemCard.appendChild(pre);
          }
          archList.appendChild(itemCard);
        }
        details.appendChild(archList);
        container.appendChild(details);
      }
    }

    // --- Tab 3: Sessions ---
    function renderSessionsTab(container) {
      const t = getCopy();
      const scopeId = state.selectedScopeId;
      if (!scopeId) {
        container.appendChild(mk('div', 'ag-mem-empty', t.noScopeSelected));
        return;
      }
      if (state.loadingScope && (!state.scopeData || state.scopeData.scopeId !== scopeId)) {
        container.appendChild(mk('div', 'ag-mem-empty', t.loading));
        return;
      }

      // learned.md editable card
      const learnedDoc = findScopeDoc('learned.md');
      const baseline = getEditableDocBaseline(learnedDoc);
      const dKey = draftKey(scopeId, 'learned.md');
      const curVal = state.drafts.has(dKey) ? state.drafts.get(dKey) : baseline;

      const learnedCard = mk('div', 'ag-mem-card');
      const lHead = mk('div', 'ag-mem-card-head');
      const lLeft = mk('div', 'ag-mem-card-head-left');
      lLeft.appendChild(mk('span', 'ag-mem-card-title ag-mem-mono', 'learned.md'));

      const lRight = mk('div', 'ag-mem-card-head-right');
      appendToastIfAny(lRight, 'sessions-learned');

      const isSaving = state.busyAction === 'save:learned.md';
      const saveBtn = mk('button', 'ag-mem-btn ag-mem-btn-primary', isSaving ? t.saving : t.save);
      saveBtn.type = 'button';
      saveBtn.disabled = isSaving || curVal === baseline;

      const ta = mk('textarea', 'ag-mem-editor ag-mem-editor-sm ag-mem-mono');
      ta.spellcheck = false;
      ta.placeholder = t.learnedPlaceholder;
      ta.value = curVal;
      ta.addEventListener('input', () => {
        const v = ta.value;
        if (v === baseline) state.drafts.delete(dKey);
        else state.drafts.set(dKey, v);
        saveBtn.disabled = state.busyAction === 'save:learned.md' || v === baseline;
      });
      ta.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          if (!saveBtn.disabled) saveDocContent(scopeId, 'learned.md', ta.value, 'sessions-learned');
        }
      });
      saveBtn.addEventListener('click', () => {
        if (!saveBtn.disabled) saveDocContent(scopeId, 'learned.md', ta.value, 'sessions-learned');
      });

      lRight.appendChild(saveBtn);
      lHead.appendChild(lLeft);
      lHead.appendChild(lRight);
      learnedCard.appendChild(lHead);
      learnedCard.appendChild(ta);
      container.appendChild(learnedCard);

      // rollout_summaries/
      const docs = Array.isArray(state.scopeData?.docs) ? state.scopeData.docs : [];
      const rollouts = docs
        .filter((d) => d && d.tier === 'rollout')
        .slice()
        .sort((a, b) => (Number(b.mtimeMs) || 0) - (Number(a.mtimeMs) || 0));

      container.appendChild(mk('div', 'ag-mem-sec-label', `${t.rolloutsHeader} (${rollouts.length})`));
      if (!rollouts.length) {
        container.appendChild(mk('div', 'ag-mem-empty', t.noRollouts));
      } else {
        const rList = mk('div', 'ag-mem-list');
        for (const rDoc of rollouts) {
          const isExp = state.expandedRolloutRel === rDoc.relPath;
          const card = mk('div', 'ag-mem-item-card');

          const row = mk('button', 'ag-mem-item-row');
          row.type = 'button';
          const mainCol = mk('div', 'ag-mem-item-main');
          const topLine = mk('div', 'ag-mem-item-top');
          topLine.appendChild(mk('span', 'ag-mem-item-title', rDoc.title || rDoc.relPath));
          topLine.appendChild(mk('span', 'ag-mem-item-path ag-mem-mono', rDoc.relPath));
          mainCol.appendChild(topLine);
          if (rDoc.description) {
            mainCol.appendChild(mk('div', 'ag-mem-item-desc', rDoc.description));
          }
          const metaStr = [formatShortDate(rDoc.mtimeMs, state.lang), formatBytes(rDoc.size)]
            .filter(Boolean)
            .join(' · ');
          row.appendChild(mainCol);
          row.appendChild(mk('span', 'ag-mem-item-path ag-mem-mono', metaStr));
          row.addEventListener('click', () => {
            clearConfirmDelete();
            state.expandedRolloutRel = isExp ? '' : rDoc.relPath;
            renderActiveTabBody();
          });
          card.appendChild(row);

          if (isExp) {
            const expWrap = mk('div', 'ag-mem-item-expand');
            expWrap.appendChild(mk('pre', 'ag-mem-preview', rDoc.body || rDoc.raw || ''));
            const actions = mk('div', 'ag-mem-item-actions');
            const confirmKey = `rollout:${rDoc.relPath}`;
            const isConfirming = state.confirmDeleteKey === confirmKey;
            const delBtn = mk(
              'button',
              'ag-mem-btn ag-mem-btn-danger',
              isConfirming ? t.confirmDelete : t.delete
            );
            delBtn.type = 'button';
            if (isConfirming) delBtn.setAttribute('data-confirm', '1');
            delBtn.disabled = state.busyAction === `del:${rDoc.relPath}`;
            delBtn.addEventListener('click', () => {
              armOrRunDelete(confirmKey, () => deleteDocRelPath(scopeId, rDoc.relPath));
            });
            actions.appendChild(delBtn);
            expWrap.appendChild(actions);
            card.appendChild(expWrap);
          }
          rList.appendChild(card);
        }
        container.appendChild(rList);
      }

      // Recent processed threads
      const threads = Array.isArray(state.scopeData?.threads) ? state.scopeData.threads : [];
      container.appendChild(mk('div', 'ag-mem-sec-label', `${t.threadsHeader} (${threads.length})`));
      if (!threads.length) {
        container.appendChild(mk('div', 'ag-mem-empty', t.noThreads));
      } else {
        const tCard = mk('div', 'ag-mem-card');
        const tList = mk('div', 'ag-mem-jobs-list');
        for (const th of threads) {
          const row = mk('div', 'ag-mem-job-row');
          const left = mk('div', 'ag-mem-item-main');
          const topLine = mk('div', 'ag-mem-item-top');
          const slug = th.rolloutSlug || String(th.conversationId || '').slice(0, 8);
          topLine.appendChild(mk('span', 'ag-mem-item-title ag-mem-mono', slug));
          const badge = mk('span', 'ag-mem-badge', th.status || 'done');
          badge.setAttribute('data-status', th.status || 'done');
          topLine.appendChild(badge);
          if (th.stepCount) {
            topLine.appendChild(mk('span', 'ag-mem-item-path', t.stepsCount(th.stepCount)));
          }
          left.appendChild(topLine);
          if (th.rolloutSummary) {
            left.appendChild(mk('div', 'ag-mem-item-desc', th.rolloutSummary));
          }
          row.appendChild(left);
          row.appendChild(mk('span', 'ag-mem-item-path ag-mem-mono', formatShortDate(th.processedAt, state.lang)));
          tList.appendChild(row);
        }
        tCard.appendChild(tList);
        container.appendChild(tCard);
      }
    }

    // --- Tab 4: Search ---
    function appendMarkedText(parent, snippet, query) {
      const doc = getDoc();
      const segs = parseMarkedSnippet(snippet, query);
      for (const seg of segs) {
        if (seg.mark) {
          const m = doc.createElement('mark');
          m.className = 'ag-mem-mark';
          m.textContent = seg.text;
          parent.appendChild(m);
        } else {
          parent.appendChild(doc.createTextNode(seg.text));
        }
      }
    }

    function renderSearchResultsInto(resultsBox) {
      const t = getCopy();
      clearNode(resultsBox);

      const q = state.search.query.trim();
      if (q.length < 2) {
        resultsBox.appendChild(mk('div', 'ag-mem-empty', t.searchHint));
        return;
      }
      if (state.search.loading) {
        resultsBox.appendChild(mk('div', 'ag-mem-empty', t.loading));
        return;
      }

      const memHits = state.search.memoryHits || [];
      const chatHits = state.search.includePastChats ? state.search.chatHits || [] : [];

      if (!memHits.length && !chatHits.length) {
        resultsBox.appendChild(mk('div', 'ag-mem-empty', t.noSearchHits));
        return;
      }

      if (memHits.length > 0) {
        resultsBox.appendChild(mk('div', 'ag-mem-sec-label', t.memoryHitsHeader(memHits.length)));
        const mList = mk('div', 'ag-mem-list');
        for (const hit of memHits) {
          const card = mk('div', 'ag-mem-item-card');
          const btn = mk('button', 'ag-mem-item-row');
          btn.type = 'button';

          const mainCol = mk('div', 'ag-mem-item-main');
          const topLine = mk('div', 'ag-mem-item-top');
          topLine.appendChild(mk('span', 'ag-mem-badge', hit.docType || hit.tier || 'memory'));
          topLine.appendChild(mk('span', 'ag-mem-item-title', hit.title || hit.relPath));
          topLine.appendChild(mk('span', 'ag-mem-item-path ag-mem-mono', hit.relPath || ''));
          mainCol.appendChild(topLine);

          const snipDiv = mk('div', 'ag-mem-hit-snippet');
          appendMarkedText(snipDiv, hit.snippet || hit.description || '', q);
          mainCol.appendChild(snipDiv);

          const scoreTxt = Number.isFinite(Number(hit.score)) ? Number(hit.score).toFixed(2) : '';
          btn.appendChild(mainCol);
          btn.appendChild(mk('span', 'ag-mem-item-path ag-mem-mono', scoreTxt));

          btn.addEventListener('click', async () => {
            const targetScope = hit.scopeId || state.selectedScopeId;
            const rel = String(hit.relPath || '');
            const relLow = rel.toLowerCase();
            let destTab = 'topics';
            if (relLow === 'memory.md' || relLow === 'memory_summary.md') {
              destTab = 'core';
            } else if (relLow === 'learned.md' || relLow.startsWith('rollout_summaries/')) {
              destTab = 'sessions';
              if (relLow.startsWith('rollout_summaries/')) state.expandedRolloutRel = rel;
            } else if (relLow.startsWith('claude-import/')) {
              destTab = 'topics';
              state.archiveDetailsOpen = true;
              state.expandedArchiveRel = rel;
            } else {
              destTab = 'topics';
              state.expandedTopicRel = rel;
            }
            state.activeTab = destTab;
            if (targetScope && targetScope !== state.selectedScopeId) {
              await loadScope(targetScope);
            } else {
              renderModalSync();
            }
          });

          card.appendChild(btn);
          mList.appendChild(card);
        }
        resultsBox.appendChild(mList);
      }

      if (chatHits.length > 0) {
        resultsBox.appendChild(mk('div', 'ag-mem-sec-label', t.chatHitsHeader(chatHits.length)));
        const cList = mk('div', 'ag-mem-list');
        for (const ch of chatHits) {
          const card = mk('div', 'ag-mem-item-card');
          const row = mk('div', 'ag-mem-item-row');
          row.style.cursor = 'default';

          const mainCol = mk('div', 'ag-mem-item-main');
          const topLine = mk('div', 'ag-mem-item-top');
          topLine.appendChild(mk('span', 'ag-mem-item-title', ch.title || ch.conversationId || 'Chat'));
          if (ch.workspace) {
            topLine.appendChild(
              mk('span', 'ag-mem-item-path ag-mem-mono', truncateMiddlePath(ch.workspace, 44))
            );
          }
          mainCol.appendChild(topLine);

          if (ch.snippet) {
            const snipDiv = mk('div', 'ag-mem-hit-snippet');
            appendMarkedText(snipDiv, ch.snippet, q);
            mainCol.appendChild(snipDiv);
          }

          row.appendChild(mainCol);
          row.appendChild(
            mk('span', 'ag-mem-item-path ag-mem-mono', formatShortDate(ch.lastModifiedTime, state.lang))
          );
          card.appendChild(row);
          cList.appendChild(card);
        }
        resultsBox.appendChild(cList);
      }
    }

    function renderSearchTab(container) {
      const t = getCopy();

      const bar = mk('div', 'ag-mem-search-bar');
      const inputWrap = mk('div', 'ag-mem-search-input-wrap');
      const input = mk('input', 'ag-mem-input');
      input.type = 'search';
      input.placeholder = t.searchPlaceholder;
      input.value = state.search.query;
      input.addEventListener('input', () => {
        state.search.query = input.value;
        scheduleSearch();
      });
      inputWrap.appendChild(input);

      const scopePill = mk(
        'button',
        'ag-mem-toggle-pill',
        state.search.scopeMode === 'current' ? t.thisProject : t.allProjects
      );
      scopePill.type = 'button';
      scopePill.setAttribute('data-on', state.search.scopeMode === 'current' ? '1' : '0');
      scopePill.addEventListener('click', () => {
        state.search.scopeMode = state.search.scopeMode === 'current' ? 'all' : 'current';
        scopePill.textContent = state.search.scopeMode === 'current' ? t.thisProject : t.allProjects;
        scopePill.setAttribute('data-on', state.search.scopeMode === 'current' ? '1' : '0');
        triggerSearchNow();
      });

      const chatsPill = mk('button', 'ag-mem-toggle-pill', t.pastChats);
      chatsPill.type = 'button';
      chatsPill.setAttribute('role', 'switch');
      chatsPill.setAttribute('aria-checked', state.search.includePastChats ? 'true' : 'false');
      chatsPill.setAttribute('data-on', state.search.includePastChats ? '1' : '0');
      chatsPill.addEventListener('click', () => {
        state.search.includePastChats = !state.search.includePastChats;
        chatsPill.setAttribute('aria-checked', state.search.includePastChats ? 'true' : 'false');
        chatsPill.setAttribute('data-on', state.search.includePastChats ? '1' : '0');
        triggerSearchNow();
      });

      bar.appendChild(inputWrap);
      bar.appendChild(scopePill);
      bar.appendChild(chatsPill);
      container.appendChild(bar);

      const resultsBox = mk('div', 'ag-mem-list');
      domRefs.searchInput = input;
      domRefs.searchResultsBox = resultsBox;
      renderSearchResultsInto(resultsBox);
      container.appendChild(resultsBox);
    }

    // --- Tab 5: Daemon ---
    function renderDaemonTab(container) {
      const t = getCopy();
      const cfg = state.overview.config || {};
      const isPaused = Boolean(cfg.paused);

      // Action buttons row
      const actRow = mk('div', 'ag-mem-action-row');
      const dreamBtn = mk('button', 'ag-mem-btn', t.dreamNow);
      dreamBtn.type = 'button';
      dreamBtn.disabled = !state.selectedScopeId || state.offline || Boolean(state.busyAction);
      dreamBtn.addEventListener('click', () => {
        if (state.selectedScopeId) triggerDaemonJob('dream_now', state.selectedScopeId, 'daemon-act');
      });

      const extractBtn = mk('button', 'ag-mem-btn', t.extractRecent);
      extractBtn.type = 'button';
      extractBtn.disabled = state.offline || Boolean(state.busyAction);
      extractBtn.addEventListener('click', () => {
        triggerDaemonJob('extract_recent', state.selectedScopeId || '', 'daemon-act');
      });

      const reindexBtn = mk('button', 'ag-mem-btn', t.reindexAll);
      reindexBtn.type = 'button';
      reindexBtn.disabled = state.offline || Boolean(state.busyAction);
      reindexBtn.addEventListener('click', () => {
        triggerDaemonJob('reindex_all', '', 'daemon-act');
      });

      const pauseBtn = mk('button', 'ag-mem-btn', isPaused ? t.resume : t.pause);
      pauseBtn.type = 'button';
      pauseBtn.disabled = state.offline || Boolean(state.busyAction);
      pauseBtn.addEventListener('click', () => {
        patchDaemonConfig({ paused: !isPaused }, 'daemon-act');
      });

      actRow.appendChild(dreamBtn);
      actRow.appendChild(extractBtn);
      actRow.appendChild(reindexBtn);
      actRow.appendChild(pauseBtn);
      appendToastIfAny(actRow, 'daemon-act');
      container.appendChild(actRow);

      // Editable settings grid
      if (!state.cfgDraft) syncCfgDraftFromConfig(cfg);
      const draft = state.cfgDraft;

      const cfgCard = mk('div', 'ag-mem-card');
      const cfgHead = mk('div', 'ag-mem-card-head');
      cfgHead.appendChild(mk('span', 'ag-mem-card-title', t.settingsTitle));

      const cfgRight = mk('div', 'ag-mem-card-head-right');
      appendToastIfAny(cfgRight, 'daemon-cfg');
      const applyBtn = mk('button', 'ag-mem-btn ag-mem-btn-primary', t.apply);
      applyBtn.type = 'button';
      applyBtn.disabled = !state.cfgDirty || state.offline || state.busyAction === 'cfg-save';
      cfgRight.appendChild(applyBtn);
      cfgHead.appendChild(cfgRight);
      cfgCard.appendChild(cfgHead);

      const grid = mk('div', 'ag-mem-cfg-grid');
      const fields = [
        { key: 'idleMinutes', label: t.cfgIdleMinutes, type: 'number', min: 1, max: 120 },
        { key: 'minUserMessages', label: t.cfgMinUserMessages, type: 'number', min: 1, max: 50 },
        { key: 'dreamEveryRollouts', label: t.cfgDreamEveryRollouts, type: 'number', min: 1, max: 50 },
        { key: 'memoryMdMaxLines', label: t.cfgMemoryMdMaxLines, type: 'number', min: 30, max: 500 },
        { key: 'recallTopK', label: t.cfgRecallTopK, type: 'number', min: 1, max: 15 },
        { key: 'workerModel', label: t.cfgWorkerModel, type: 'text' },
      ];

      for (const f of fields) {
        const wrap = mk('label', 'ag-mem-field');
        wrap.appendChild(mk('span', 'ag-mem-field-lbl', f.label));
        const inp = mk('input', f.type === 'text' ? 'ag-mem-input ag-mem-mono' : 'ag-mem-input');
        inp.type = f.type;
        if (f.min !== undefined) inp.min = String(f.min);
        if (f.max !== undefined) inp.max = String(f.max);
        inp.value = String(draft[f.key] ?? '');
        inp.addEventListener('input', () => {
          draft[f.key] = f.type === 'number' ? Number(inp.value) : inp.value;
          state.cfgDirty = true;
          applyBtn.disabled = state.offline || state.busyAction === 'cfg-save';
        });
        wrap.appendChild(inp);
        grid.appendChild(wrap);
      }

      applyBtn.addEventListener('click', () => {
        if (applyBtn.disabled) return;
        const patch = {
          idleMinutes: Math.max(1, Number(draft.idleMinutes) || 2),
          minUserMessages: Math.max(1, Number(draft.minUserMessages) || 4),
          dreamEveryRollouts: Math.max(1, Number(draft.dreamEveryRollouts) || 5),
          memoryMdMaxLines: Math.min(500, Math.max(30, Number(draft.memoryMdMaxLines) || 150)),
          recallTopK: Math.min(15, Math.max(1, Number(draft.recallTopK) || 3)),
          workerModel: String(draft.workerModel || '').trim() || 'gemini-4-hydrogen-xhigh',
        };
        patchDaemonConfig(patch, 'daemon-cfg');
      });

      cfgCard.appendChild(grid);
      container.appendChild(cfgCard);

      // Job queue table/list
      const jobs = Array.isArray(state.overview.jobs) ? state.overview.jobs : [];
      const jobsCard = mk('div', 'ag-mem-card');
      const jHead = mk('div', 'ag-mem-card-head');
      jHead.appendChild(mk('span', 'ag-mem-card-title', `${t.jobsTitle} (${jobs.length})`));
      jobsCard.appendChild(jHead);

      if (!jobs.length) {
        jobsCard.appendChild(mk('div', 'ag-mem-empty', t.noJobs));
      } else {
        const jList = mk('div', 'ag-mem-jobs-list');
        for (const jb of jobs) {
          if (!jb) continue;
          const row = mk('div', 'ag-mem-job-row');
          const left = mk('div', 'ag-mem-item-main');
          const topLine = mk('div', 'ag-mem-item-top');
          const stBadge = mk('span', 'ag-mem-badge', jb.status || 'pending');
          stBadge.setAttribute('data-status', jb.status || 'pending');
          topLine.appendChild(mk('span', 'ag-mem-badge ag-mem-mono', jb.kind || 'job'));
          topLine.appendChild(stBadge);
          topLine.appendChild(mk('span', 'ag-mem-item-path ag-mem-mono', jb.jobKey || jb.job_key || ''));
          left.appendChild(topLine);

          const errText = jb.lastError || jb.last_error || '';
          if (errText) {
            left.appendChild(mk('div', 'ag-mem-job-err ag-mem-mono', errText));
          }

          row.appendChild(left);
          row.appendChild(
            mk(
              'span',
              'ag-mem-item-path ag-mem-mono',
              formatShortDate(jb.updatedAt || jb.updated_at, state.lang)
            )
          );
          jList.appendChild(row);
        }
        jobsCard.appendChild(jList);
      }
      container.appendChild(jobsCard);
    }

    function renderActiveTabBody() {
      if (!modalEl || !domRefs) return;
      const doc = getDoc();
      if (state.activeTab === 'search' && domRefs.renderedTab === 'search' && domRefs.searchInput) {
        if (doc?.activeElement === domRefs.searchInput) {
          if (domRefs.searchResultsBox) renderSearchResultsInto(domRefs.searchResultsBox);
          return;
        }
      }

      domRefs.searchInput = null;
      domRefs.searchResultsBox = null;
      clearNode(domRefs.body);
      domRefs.renderedTab = state.activeTab;

      if (state.activeTab === 'core') renderCoreTab(domRefs.body);
      else if (state.activeTab === 'topics') renderTopicsTab(domRefs.body);
      else if (state.activeTab === 'sessions') renderSessionsTab(domRefs.body);
      else if (state.activeTab === 'search') renderSearchTab(domRefs.body);
      else if (state.activeTab === 'daemon') renderDaemonTab(domRefs.body);
    }

    // --- Public Controller Lifecycle ---

    function mount() {
      destroyed = false;
      mounted = true;
      installBridgeResolver();
      const doc = getDoc();
      const win = getWin();

      if (!listenersBound && win && typeof win.addEventListener === 'function') {
        listenersBound = true;
        win.addEventListener('keydown', onGlobalKeyDown, true);
        if (doc && typeof doc.addEventListener === 'function') {
          doc.addEventListener('visibilitychange', onVisibilityChange);
        }
      }

      ensureObservers();
      syncSidebarButton();
    }

    function open(scopeOrTitle, tab) {
      if (destroyed) destroyed = false;
      if (!mounted) mount();

      const doc = getDoc();
      if (!doc || !doc.body) return;

      if (tab !== undefined && tab !== null && String(tab).trim()) {
        state.activeTab = normalizeTab(tab);
      }

      const hint = typeof scopeOrTitle === 'string' ? scopeOrTitle.trim() : '';
      if (hint) {
        state.pendingScopeHint = hint;
        if (state.overview.scopes.length > 0) {
          const hit = matchScopeByHint(state.overview.scopes, hint);
          if (hit?.scopeId) {
            state.selectedScopeId = hit.scopeId;
            state.pendingScopeHint = '';
          }
        }
      }

      const orphan = doc.getElementById(MODAL_ID);
      if (orphan && orphan !== modalEl) {
        runSelfMut(() => orphan.remove());
      }

      if (!modalEl || !modalEl.isConnected) {
        prevFocusEl = doc.activeElement && typeof doc.activeElement.focus === 'function' ? doc.activeElement : null;
        modalEl = buildModalSkeleton();
        runSelfMut(() => doc.body.appendChild(modalEl));
        const initFocus = domRefs?.filterInput || domRefs?.closeBtn || null;
        if (initFocus && typeof initFocus.focus === 'function') {
          try {
            initFocus.focus({ preventScroll: true });
          } catch {}
        }
      }

      updateSidebarButtonCopy();
      loadOverview(hint);
    }

    function close() {
      clearConfirmDelete();
      if (searchTimer) {
        clearTimeout(searchTimer);
        searchTimer = 0;
      }
      if (modalEl) {
        const el = modalEl;
        modalEl = null;
        domRefs = null;
        runSelfMut(() => el.remove());
      }
      const doc = getDoc();
      const orphan = doc?.getElementById?.(MODAL_ID);
      if (orphan) {
        runSelfMut(() => orphan.remove());
      }
      updateSidebarButtonCopy();
      const restore = prevFocusEl;
      prevFocusEl = null;
      if (restore && restore.isConnected !== false && typeof restore.focus === 'function') {
        try {
          restore.focus({ preventScroll: true });
        } catch {}
      }
    }

    function destroy() {
      destroyed = true;
      mounted = false;

      const doc = getDoc();
      const win = getWin();

      if (navSyncTimer) {
        clearTimeout(navSyncTimer);
        navSyncTimer = 0;
      }
      if (searchTimer) {
        clearTimeout(searchTimer);
        searchTimer = 0;
      }
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = 0;
      }
      clearConfirmDelete();

      for (const entry of pendingCalls.values()) {
        if (entry.timer) clearTimeout(entry.timer);
        if (typeof entry.resolve === 'function') {
          try {
            entry.resolve({ ok: false, status: 0, data: null, error: 'Destroyed', offline: false });
          } catch {}
        }
      }
      pendingCalls.clear();

      if (win?.__agPrismMemoryResolve?.__agPrismOwner) {
        try {
          delete win.__agPrismMemoryResolve;
        } catch {
          win.__agPrismMemoryResolve = undefined;
        }
      }

      if (listenersBound) {
        listenersBound = false;
        win?.removeEventListener?.('keydown', onGlobalKeyDown, true);
        doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
      }
      if (domReadyBound) {
        domReadyBound = false;
        doc?.removeEventListener?.('DOMContentLoaded', onDomReady);
      }

      disconnectObservers();
      close();

      if (sidebarBtn) {
        const btn = sidebarBtn;
        sidebarBtn = null;
        runSelfMut(() => btn.remove());
      }
      const orphanBtns = doc?.querySelectorAll?.(`[data-testid="${SB_BTN_TESTID}"], .ag-mem-sb-btn`);
      if (orphanBtns && orphanBtns.length > 0) {
        runSelfMut(() => {
          for (const b of orphanBtns) b.remove();
        });
      }
    }

    function isOpen() {
      return Boolean(modalEl && modalEl.isConnected);
    }

    return {
      mount,
      open,
      close,
      destroy,
      isOpen,
    };
  }

  const defaultController = createMemoryPanelController();
  const browserApi = {
    mount: () => defaultController.mount(),
    open: (scopeOrTitle, tab) => defaultController.open(scopeOrTitle, tab),
    close: () => defaultController.close(),
    destroy: () => defaultController.destroy(),
    isOpen: () => defaultController.isOpen(),
  };

  if (G) {
    G.__agPrismMemoryPanel = browserApi;
  }
  if (typeof window !== 'undefined' && window && window !== G) {
    window.__agPrismMemoryPanel = browserApi;
  }
  if (typeof globalThis !== 'undefined' && globalThis && globalThis !== G) {
    globalThis.__agPrismMemoryPanel = browserApi;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      createMemoryPanelController,
      matchScopeByHint,
      countLines,
      parseMarkedSnippet,
    };
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
