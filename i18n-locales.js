(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.__agCsLocales = api;
    if (typeof window !== 'undefined' && window !== root) window.__agCsLocales = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  const SUPPORTED_LANGS = Object.freeze(['en', 'ru']);
  const LANG_IDS = SUPPORTED_LANGS;
  const LANG_INDEX = Object.freeze({ en: 0, ru: 1 });

  function resolveLangId(lang) {
    const core = typeof globalThis !== 'undefined' ? globalThis.__agCsI18nCore : null;
    if (core && typeof core.normalizeLanguage === 'function') return core.normalizeLanguage(lang, 'en');
    if (typeof lang !== 'string') return 'en';
    const clean = lang.trim().toLowerCase().replace(/_/g, '-').split(/[.@]/)[0];
    return clean === 'ru' || clean.startsWith('ru-') || clean === 'russian' || clean === 'русский' ? 'ru' : 'en';
  }

  const UI_TABLE = {
    sectionTitle: ['Obsidian Prism', 'Obsidian Prism'],
    foldExpandHint: ['Click to expand appearance & feature settings', 'Раскрыть настройки оформления и функций'],
    foldCollapseHint: ['Click to collapse settings panel', 'Свернуть панель настроек'],
    subTabAppearance: ['Appearance', 'Оформление'],
    subTabWorkspace: ['Workspace', 'Область'],
    subTabModules: ['Modules', 'Модули'],
    subTabConfig: ['Config', 'Конфиг'],
    grpAppearance: ['Appearance & Layout', 'Оформление и интерфейс'],
    grpWorkspace: ['Composer, Sidebar & Mascots', 'Поле ввода, панель и маскоты'],
    groupModules: ['Utility Modules', 'Модули'],
    grpConfig: ['Configuration Backup & Reset', 'Резервная копия и сброс'],
    onLabel: ['On', 'Вкл'],
    offLabel: ['Off', 'Выкл'],
    optAutoCoexist: ['Auto', 'Авто'],
    setPaletteTitle: ['Color Palette', 'Цветовая палитра'],
    setPaletteDesc: ['Follow host theme or switch to Obsidian, Alabaster Warm, or Claude.', 'Следовать теме редактора или выбрать Obsidian, Alabaster Warm или Claude.'],
    optHost: ['Follow Host', 'Как в редакторе'],
    optObsidian: ['Obsidian', 'Obsidian'],
    optWarm: ['Alabaster Warm', 'Alabaster Warm'],
    optClaude: ['Claude', 'Claude'],
    setLightPresetTitle: ['Daylight Light Preset', 'Светлый пресет'],
    setLightPresetDesc: ['Tune surface contrast and tint in light mode.', 'Контрастность и оттенок поверхностей в светлой теме.'],
    optLightCrystal: ['Daylight Crystal', 'Кристалл'],
    optLightAlabaster: ['Warm Alabaster', 'Тёплый алебастр'],
    lightPresetHintDark: ['Active in Light mode — switch host theme to Light to preview', 'Работает в светлой теме — переключите тему редактора на светлую'],
    lightPresetHintWarm: ['Alabaster Warm palette automatically applies warm linen surface', 'Палитра Alabaster Warm автоматически применяет тёплую поверхность'],
    lightPresetHintClaude: ['Claude palette automatically applies warm linen surface in Light mode', 'Палитра Claude в светлой теме автоматически применяет тёплую поверхность'],
    lightPresetHintHost: ['Following host theme — select Obsidian in Light mode to customize', 'Следует теме редактора — выберите Obsidian в светлой теме для настройки'],
    setAccentToneTitle: ['Accent Tone', 'Акцентный цвет'],
    setAccentToneDesc: ['Adjust accent hue for controls, focus rings, and charts.', 'Оттенок активных элементов, рамок фокуса и графиков.'],
    optToneFollow: ['Follow Model', 'По модели'],
    optToneCobalt: ['Cobalt', 'Кобальт'],
    optToneIris: ['Iris', 'Ирис'],
    optToneAmber: ['Amber', 'Янтарь'],
    optToneMono: ['Monochrome', 'Монохром'],
    setCornerStyleTitle: ['Corner Style', 'Скругление углов'],
    setCornerStyleDesc: ['Border radius curvature across composer, cards, and popovers.', 'Радиус скругления поля ввода, карточек и окон.'],
    optCornerSharp: ['Sharp', 'Чёткое'],
    optCornerBalanced: ['Balanced', 'Сбалансированное'],
    optCornerSoft: ['Soft', 'Мягкое'],
    setChatFontTitle: ['Response Font', 'Шрифт ответов'],
    setChatFontDesc: ['Typography style for assistant prose (UI stays Sans, code stays Mono).', 'Типографика текста ответов (интерфейс остаётся Sans, код — моноширинный).'],
    optChatFontSans: ['Sans', 'Sans'],
    optChatFontSerif: ['Serif', 'Serif'],
    setCodeFontTitle: ['Code Font', 'Шрифт кода'],
    setCodeFontDesc: ['Preferred monospace font for code blocks and inline code.', 'Моноширинный шрифт для блоков и фрагментов кода.'],
    optFontDefault: ['Default', 'По умолчанию'],
    optFontSfmono: ['SF Mono / Consolas', 'SF Mono / Consolas'],
    setCodeLigaturesTitle: ['Code Ligatures', 'Лигатуры кода'],
    setCodeLigaturesDesc: ['Enable font ligatures (=>, !==, >=) inside code blocks.', 'Включить лигатуры (=>, !==, >=) в блоках кода.'],
    setHomeLayoutTitle: ['Home Layout', 'Стартовый экран'],
    setHomeLayoutDesc: ['Switch new-conversation home layout.', 'Режим оформления экрана нового диалога.'],
    optStudio: ['Studio', 'Studio'],
    optClassic: ['Classic', 'Классический'],
    optNativeOff: ['Off', 'Выкл'],
    setLanguageTitle: ['UI Language', 'Язык интерфейса'],
    setLanguageDesc: ['Language for Obsidian Prism dashboard and settings UI.', 'Язык панели статистики и настроек Obsidian Prism.'],
    optMotionOff: ['Off', 'Выкл'],
    optMotionSubtle: ['Subtle', 'Плавная'],
    optMotionStandard: ['Standard', 'Стандарт'],
    optMotionUltra: ['Ultra', 'Ультра'],
    setComposerTitle: ['Composer Restyle', 'Оформление поля ввода'],
    setComposerDesc: ['Minimalist input box and clean canvas footer.', 'Минималистичное поле ввода и чистая нижняя панель.'],
    setPlaceholderTitle: ['Placeholder Style', 'Подсказка ввода'],
    setPlaceholderDesc: ['Switch between Studio placeholder copy and host default.', 'Подсказка Studio или стандартный текст редактора.'],
    optPlaceholderStudio: ['Studio', 'Studio'],
    optPlaceholderHost: ['Host', 'Редактор'],
    setSmoothCaretTitle: ['Smooth Caret', 'Плавный курсор'],
    setSmoothCaretDesc: ['Enable smooth gliding caret interpolation in composer.', 'Плавное скольжение курсора в поле ввода.'],
    setScrollBottomTitle: ['Scroll-to-Bottom', 'Прокрутка вниз'],
    setScrollBottomDesc: ['Inertial glide on click or native instant jump.', 'Инерционная прокрутка по клику или мгновенный переход.'],
    optScrollBottomSmooth: ['Smooth', 'Плавная'],
    optScrollBottomInstant: ['Instant', 'Мгновенная'],
    rowContextMenuTitle: ['Context Menu (/btw)', 'Контекстное меню (/btw)'],
    rowContextMenuDesc: ['Right-click in chat for /btw or /compact (Shift+Right-Click for native).', 'ПКМ в диалоге для /btw и /compact (Shift+ПКМ — стандартное меню).'],
    setSidebarTitle: ['Sidebar Restyle', 'Оформление сайдбара'],
    setSidebarDesc: ['Apply refined row height and hover plates to sidebar.', 'Аккуратная высота строк и подсветка в боковой панели.'],
    setSidebarCompactTitle: ['Sidebar Compact', 'Компактный сайдбар'],
    setSidebarCompactDesc: ['Tighten sidebar row height from 28px to 24px.', 'Уменьшить высоту строк боковой панели с 28px до 24px.'],
    setMascotTitle: ['Mascots', 'Маскоты'],
    setMascotDesc: ['Interactive pixel companions on the composer.', 'Интерактивные пиксельные компаньоны над полем ввода.'],
    optMascotAll3: ['All 3', 'Все 3'],
    optMascotCrabCat: ['Crab + Cat', 'Краб + Кот'],
    optMascotCrab: ['Crab', 'Краб'],
    optMascotCat: ['Cat', 'Кот'],
    optMascotOff: ['Off', 'Выкл'],
    setTelemetryTitle: ['Telemetry Context HUD', 'Индикатор контекста'],
    setTelemetryDesc: ['Show context usage, token speed, and compact action in footer.', 'Контекст, скорость токенов и /compact в нижней панели.'],
    setEffortSliderTitle: ['Reasoning Effort Slider', 'Слайдер глубины'],
    setEffortSliderDesc: ['Add a reasoning effort slider inside the model selector.', 'Слайдер уровня рассуждения внутри меню модели.'],
    setEffortMemoryTitle: ['Remember Effort Per Model', 'Память уровня по модели'],
    setEffortMemoryDesc: ['Remember last effort per model even when the slider is off.', 'Сохранять последний уровень рассуждения для каждой модели.'],
    setOmniTitle: ['File & Media Viewer', 'Просмотрщик файлов'],
    setOmniDesc: ['Link handling, file context menu, and side-pane preview.', 'Ссылки, меню файлов и предпросмотр в боковой панели.'],
    setLinkTargetTitle: ['Web Link Target', 'Веб-ссылки'],
    setLinkTargetDesc: ['Default click target for web links (Ctrl/Cmd+Click inverts).', 'Куда открывать веб-ссылки по клику (Ctrl/Cmd — наоборот).'],
    setExecVizTitle: ['Execution Visualizer', 'Визуализатор выполнения'],
    setExecVizDesc: ['Tool waterfall timeline, live swarm mini-graph, and active status spinner.', 'Таймлайн вызовов инструментов, мини-граф роя и анимированный спиннер статуса.'],
    optLinkBuiltin: ['Side Pane', 'Боковая панель'],
    optLinkExternal: ['System Browser', 'Внешний браузер'],
    cfgToolbarTitle: ['Configuration Backup & Reset', 'Резервная копия и сброс'],
    cfgToolbarHint: ['Export settings to JSON, import a backup, or reset defaults.', 'Экспорт настроек в JSON, импорт из файла или сброс.'],
    cfgExportBtn: ['Export JSON', 'Экспорт JSON'],
    cfgImportBtn: ['Import JSON', 'Импорт JSON'],
    cfgResetBtn: ['Reset Defaults', 'Сброс настроек'],
    cfgExportOk: ['Exported config JSON', 'Конфигурация экспортирована'],
    cfgImportOk: ['Validated and restored settings', 'Настройки проверены и применены'],
    cfgImportErr: ['Invalid JSON or no recognized keys', 'Некорректный JSON или нет известных ключей'],
    cfgResetOk: ['Restored default settings', 'Настройки сброшены по умолчанию'],
    studioPlaceholder: ['Describe a task or ask a question', 'Опишите задачу или задайте вопрос'],
    tabOverview: ['Overview', 'Обзор'],
    tabModels: ['Models', 'Модели'],
    kpiSessions: ['Sessions', 'Сессии'],
    kpiCalls: ['Messages', 'Сообщения'],
    kpiTokens: ['Total tokens', 'Всего токенов'],
    kpiDays: ['Active days', 'Активных дней'],
    kpiStreak: ['Current streak', 'Текущая серия'],
    kpiLongestStreak: ['Longest streak', 'Лучшая серия'],
    kpiPeakHour: ['Peak hour', 'Пиковый час'],
    kpiFavModel: ['Favorite model', 'Любимая модель'],
    dayShortUnit: ['d', 'д'],
    cacheShort: ['Cache', 'Кэш'],
    noModelUsage: ['No model usage data yet', 'Данных по моделям пока нет'],
    sessionsUnit: ['sessions', 'сессий'],
    subagentsUnit: ['subagents', 'субагентов'],
    swarmBadge: ['Swarm', 'Рой'],
    tokensInShort: ['in', 'вх.'],
    tokensOutShort: ['out', 'вых.'],
    tokenUnit: ['tokens', 'токенов'],
    showLess: ['Show less', 'Свернуть'],
    homeScopeAll: ['All', 'Все'],
    homeScopeActive: ['Current', 'Текущие'],
    homeScopeActiveCount: ['Active', 'Активных'],
    homeScopeArchivedCount: ['Archived', 'В архиве'],
    homeLocalOnlyTag: ['Local only', 'Локально'],
    homeLocalScopeNote: ['Counts saved local sessions only (excludes cloud)', 'Учитываются только локально сохранённые сессии'],
    sidebarMoreLabel: ['More', 'Ещё'],
    sidebarLessLabel: ['Less', 'Скрыть'],
    effortTitle: ['Reasoning effort', 'Глубина рассуждения'],
    omniOpenBuiltin: ['Open in Side Pane', 'Открыть в боковой панели'],
    omniOpenPreview: ['Preview in Workbench', 'Предпросмотр в Workbench'],
    omniOpenExternal: ['Open in Default App', 'Открыть в приложении'],
    omniOpenBrowser: ['Open in System Browser', 'Открыть в браузере'],
    omniRevealFolder: ['Reveal in Folder', 'Показать в папке'],
    omniInsertMention: ['Insert as @Mention', 'Вставить как @упоминание'],
    omniCopyLink: ['Copy Link URL', 'Копировать ссылку'],
    omniCopyAbsPath: ['Copy Absolute Path', 'Копировать полный путь'],
    omniCopyRelPath: ['Copy Relative Path', 'Копировать относительный путь'],
    omniCopyText: ['Copy Text', 'Копировать текст'],
    omniZoomDiagram: ['Zoom Diagram', 'Увеличить диаграмму'],
    omniViewWorkbench: ['Workbench View', 'Вид Workbench'],
    omniViewRaw: ['Raw View', 'Исходный вид'],
    omniViewPreview: ['Preview', 'Предпросмотр'],
    omniViewSource: ['Source', 'Исходник'],
    omniSandboxIsolated: ['Sandbox Isolated', 'Песочница'],
    omniCopied: ['Copied', 'Скопировано'],
    omniMermaidDiagram: ['Mermaid Diagram', 'Диаграмма Mermaid'],
    omniMermaidSvg: ['Mermaid SVG', 'Mermaid SVG'],
    omniHintClick: ['Click', 'Клик'],
    omniHintCtrlClick: ['Ctrl+Click', 'Ctrl+клик'],
    inlineDiffOpenSidebar: ['Open in Sidebar', 'Открыть в боковой панели'],
    inlineDiffCollapse: ['Collapse', 'Свернуть'],
    inlineDiffLoading: ['Loading diff...', 'Загрузка diff...'],
    inlineDiffBinary: ['Binary file cannot be previewed inline. Right-click to open in Sidebar.', 'Бинарный файл нельзя показать встроенно. ПКМ — открыть в боковой панели.'],
    inlineDiffNoPreview: ['Full hunk text is not cached on this step. Right-click to open full diff in Sidebar.', 'Полный diff недоступен на этом шаге. ПКМ — открыть в боковой панели.'],
    inlineDiffSnapshotNotice: ['Not tracked by Git · previewing current file (right-click to open full diff in Sidebar)', 'Не отслеживается Git · предпросмотр файла (ПКМ — открыть в боковой панели)'],
    inlineDiffLongLinesTag: ['long line', 'длинная строка'],
    inlineDiffMenuExpand: ['Expand inline diff', 'Развернуть inline diff'],
    inlineDiffMenuCollapse: ['Collapse inline diff', 'Свернуть inline diff'],
    inlineDiffMenuCopyPath: ['Copy file path', 'Копировать путь'],
    inlineDiffLargeExpandBtn: ['⋯ Showing key hunks · Click to open full diff in Sidebar', '⋯ Ключевые фрагменты · Нажмите, чтобы открыть полный diff'],
  };

  const UI_STRINGS = { en: {}, ru: {} };
  for (const key of Object.keys(UI_TABLE)) {
    const row = UI_TABLE[key];
    UI_STRINGS.en[key] = row[0];
    UI_STRINGS.ru[key] = row[1] ?? row[0];
  }

  const RUNTIME_UI_KEYS = Object.freeze([
    'studioPlaceholder', 'optObsidian', 'optWarm', 'optClaude', 'optHost', 'optLightCrystal', 'optLightAlabaster',
    'optMotionOff', 'optMotionSubtle', 'optMotionStandard', 'optMotionUltra',
    'tabOverview', 'tabModels', 'kpiSessions', 'kpiCalls', 'kpiTokens', 'kpiDays',
    'kpiStreak', 'kpiLongestStreak', 'kpiPeakHour', 'kpiFavModel', 'dayShortUnit', 'cacheShort',
    'noModelUsage', 'sessionsUnit', 'subagentsUnit', 'swarmBadge', 'tokensInShort', 'tokensOutShort',
    'tokenUnit', 'showLess', 'homeScopeAll', 'homeScopeActive', 'homeScopeActiveCount',
    'homeScopeArchivedCount', 'homeLocalOnlyTag', 'homeLocalScopeNote',
    'sidebarMoreLabel', 'sidebarLessLabel', 'effortTitle',
    'omniOpenBuiltin', 'omniOpenPreview', 'omniOpenExternal', 'omniOpenBrowser', 'omniRevealFolder',
    'omniInsertMention', 'omniCopyLink', 'omniCopyAbsPath', 'omniCopyRelPath', 'omniCopyText',
    'omniZoomDiagram', 'omniViewWorkbench', 'omniViewRaw', 'omniViewPreview', 'omniViewSource',
    'omniSandboxIsolated', 'omniCopied', 'omniMermaidDiagram', 'omniMermaidSvg', 'omniHintClick', 'omniHintCtrlClick',
    'inlineDiffOpenSidebar', 'inlineDiffCollapse', 'inlineDiffLoading', 'inlineDiffBinary',
    'inlineDiffNoPreview', 'inlineDiffSnapshotNotice', 'inlineDiffLongLinesTag',
    'inlineDiffMenuExpand', 'inlineDiffMenuCollapse', 'inlineDiffMenuCopyPath', 'inlineDiffLargeExpandBtn',
  ]);

  function resolveUiStrings(lang) {
    const norm = resolveLangId(lang);
    const out = { ...(UI_STRINGS[norm] || UI_STRINGS.en) };
    out.swarmSplitSub = (mainPct, subPct) =>
      norm === 'ru' ? `Основной ${mainPct}% · Рой ${subPct}%` : `Main ${mainPct}% · Swarm ${subPct}%`;
    out.showMoreN = (n) => (norm === 'ru' ? `Показать ещё ${n}` : `Show ${n} more`);
    return out;
  }

  function getRuntimeUiSlice(lang) {
    const norm = resolveLangId(lang);
    const src = UI_STRINGS[norm] || UI_STRINGS.en;
    const strings = {};
    for (let i = 0; i < RUNTIME_UI_KEYS.length; i++) {
      const k = RUNTIME_UI_KEYS[i];
      if (Object.prototype.hasOwnProperty.call(src, k)) strings[k] = src[k];
    }
    return { lang: norm, strings };
  }

  function resolveLocaleBundle() {
    return null;
  }

  return {
    SUPPORTED_LANGS,
    LANG_IDS,
    LANG_INDEX,
    UI_STRINGS,
    UI_TABLE,
    RUNTIME_UI_KEYS,
    resolveUiStrings,
    getUiStrings: resolveUiStrings,
    getRuntimeUiSlice,
    resolveLocaleBundle,
    __isFullLocales: true,
  };
});
