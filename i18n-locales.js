(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.__agCsLocales = api;
    if (typeof window !== 'undefined' && window !== root) window.__agCsLocales = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  const SUPPORTED_LANGS = Object.freeze(['en', 'ru', 'zh']);
  const LANG_IDS = SUPPORTED_LANGS;
  const LANG_INDEX = Object.freeze({ en: 0, ru: 1, zh: 2 });

  function resolveLangId(lang) {
    const core = typeof globalThis !== 'undefined' ? globalThis.__agCsI18nCore : null;
    if (core && typeof core.normalizeLanguage === 'function') return core.normalizeLanguage(lang, 'en');
    if (typeof lang !== 'string') return 'en';
    const clean = lang.trim().toLowerCase().replace(/_/g, '-').split(/[.@]/)[0];
    if (clean === 'ru' || clean.startsWith('ru-') || clean === 'russian' || clean === 'русский') return 'ru';
    if (/^(?:zh|chinese$|中文$|简体中文$)/.test(clean)) return 'zh';
    return 'en';
  }

  const UI_TABLE = {
    sectionTitle: ['Slate', 'Slate', 'Slate'],
    foldExpandHint: ['Click to expand appearance & feature settings', 'Раскрыть настройки оформления и функций', '点击展开外观与功能设置'],
    foldCollapseHint: ['Click to collapse settings panel', 'Свернуть панель настроек', '点击收起设置面板'],
    subTabAppearance: ['Appearance', 'Оформление', '外观'],
    subTabWorkspace: ['Workspace', 'Область', '工作区'],
    subTabModules: ['Modules', 'Модули', '模块'],
    subTabConfig: ['Config', 'Конфиг', '配置'],
    grpAppearance: ['Appearance & Layout', 'Оформление и интерфейс', '外观与布局'],
    grpWorkspace: ['Composer, Sidebar & Mascots', 'Поле ввода, панель и маскоты', '输入框、侧栏与像素萌宠'],
    groupModules: ['Utility Modules', 'Модули', '实用模块'],
    grpConfig: ['Configuration Backup & Reset', 'Резервная копия и сброс', '配置备份与重置'],
    onLabel: ['On', 'Вкл', '开'],
    offLabel: ['Off', 'Выкл', '关'],
    optAutoCoexist: ['Auto', 'Авто', '自动'],
    setPaletteTitle: ['Color Palette', 'Цветовая палитра', '配色方案'],
    setPaletteDesc: ['Follow host theme or switch to Obsidian, Alabaster Warm, or Claude.', 'Следовать теме редактора или выбрать Obsidian, Alabaster Warm или Claude.', '跟随宿主主题，或切换为 Obsidian、Alabaster Warm、Claude 配色。'],
    optHost: ['Follow Host', 'Как в редакторе', '跟随宿主'],
    optObsidian: ['Obsidian', 'Obsidian', 'Obsidian'],
    optWarm: ['Alabaster Warm', 'Alabaster Warm', 'Alabaster Warm'],
    optClaude: ['Claude', 'Claude', 'Claude'],
    setLightPresetTitle: ['Daylight Light Preset', 'Светлый пресет', '浅色预设'],
    setLightPresetDesc: ['Tune surface contrast and tint in light mode.', 'Контрастность и оттенок поверхностей в светлой теме.', '调整浅色模式下的界面对比度与色调。'],
    optLightCrystal: ['Daylight Crystal', 'Кристалл', '晶透日光'],
    optLightAlabaster: ['Warm Alabaster', 'Тёплый алебастр', '温润暖白'],
    lightPresetHintDark: ['Active in Light mode — switch host theme to Light to preview', 'Работает в светлой теме — переключите тему редактора на светлую', '仅在浅色模式下生效 — 请将宿主主题切换为浅色以预览'],
    lightPresetHintWarm: ['Alabaster Warm palette automatically applies warm linen surface', 'Палитра Alabaster Warm автоматически применяет тёплую поверхность', 'Alabaster Warm 配色会自动应用暖亚麻质感表面'],
    lightPresetHintClaude: ['Claude palette automatically applies warm linen surface in Light mode', 'Палитра Claude в светлой теме автоматически применяет тёплую поверхность', 'Claude 配色在浅色模式下会自动应用暖亚麻质感表面'],
    lightPresetHintHost: ['Following host theme — select Obsidian in Light mode to customize', 'Следует теме редактора — выберите Obsidian в светлой теме для настройки', '当前跟随宿主主题 — 在浅色模式下选择 Obsidian 即可自定义'],
    setAccentToneTitle: ['Accent Tone', 'Акцентный цвет', '强调色调'],
    setAccentToneDesc: ['Adjust accent hue for controls, focus rings, and charts.', 'Оттенок активных элементов, рамок фокуса и графиков.', '调整控件、焦点高亮框与图表的强调色。'],
    optToneFollow: ['Follow Model', 'По модели', '跟随模型'],
    optToneCobalt: ['Cobalt', 'Кобальт', '钴蓝'],
    optToneIris: ['Iris', 'Ирис', '鸢尾紫'],
    optToneAmber: ['Amber', 'Янтарь', '琥珀金'],
    optToneMono: ['Monochrome', 'Монохром', '单色'],
    setCornerStyleTitle: ['Corner Style', 'Скругление углов', '圆角风格'],
    setCornerStyleDesc: ['Border radius curvature across composer, cards, and popovers.', 'Радиус скругления поля ввода, карточек и окон.', '控制输入框、卡片和弹窗的边框圆角弧度。'],
    optCornerSharp: ['Sharp', 'Чёткое', '锐利'],
    optCornerBalanced: ['Balanced', 'Сбалансированное', '均衡'],
    optCornerSoft: ['Soft', 'Мягкое', '柔和'],
    setChatFontTitle: ['Response Font', 'Шрифт ответов', '回复字体'],
    setChatFontDesc: ['Typography style for assistant prose (UI stays Sans, code stays Mono).', 'Типографика текста ответов (интерфейс остаётся Sans, код — моноширинный).', '设置助手回复正文字体（界面保持无衬线，代码保持等宽）。'],
    optChatFontSans: ['Sans', 'Sans', '无衬线'],
    optChatFontSerif: ['Serif', 'Serif', '衬线'],
    setCodeFontTitle: ['Code Font', 'Шрифт кода', '代码字体'],
    setCodeFontDesc: ['Preferred monospace font for code blocks and inline code.', 'Моноширинный шрифт для блоков и фрагментов кода.', '代码块与行内代码使用的首选等宽字体。'],
    optFontDefault: ['Default', 'По умолчанию', '默认'],
    optFontSfmono: ['SF Mono / Consolas', 'SF Mono / Consolas', 'SF Mono / Consolas'],
    setCodeLigaturesTitle: ['Code Ligatures', 'Лигатуры кода', '代码连字'],
    setCodeLigaturesDesc: ['Enable font ligatures (=>, !==, >=) inside code blocks.', 'Включить лигатуры (=>, !==, >=) в блоках кода.', '在代码块中启用字体连字（=>、!==、>=）。'],
    setHomeLayoutTitle: ['Home Layout', 'Стартовый экран', '主页布局'],
    setHomeLayoutDesc: ['Switch new-conversation home layout.', 'Режим оформления экрана нового диалога.', '切换新对话起始页的布局风格。'],
    optStudio: ['Studio', 'Studio', 'Studio'],
    optClassic: ['Classic', 'Классический', '经典'],
    optNativeOff: ['Off', 'Выкл', '关闭'],
    setLanguageTitle: ['UI Language', 'Язык интерфейса', '界面语言'],
    setLanguageDesc: ['Language for Slate dashboard and settings UI.', 'Язык панели статистики и настроек Slate.', '控制 Slate 统计面板与设置界面的显示语言。'],
    optMotionOff: ['Off', 'Выкл', '关闭'],
    optMotionSubtle: ['Subtle', 'Плавная', '轻柔'],
    optMotionStandard: ['Standard', 'Стандарт', '标准'],
    optMotionUltra: ['Ultra', 'Ультра', '极致'],
    setComposerTitle: ['Composer Restyle', 'Оформление поля ввода', '输入框美化'],
    setComposerDesc: ['Minimalist input box and clean canvas footer.', 'Минималистичное поле ввода и чистая нижняя панель.', '极简风格输入框与清爽画布底栏。'],
    setPlaceholderTitle: ['Placeholder Style', 'Подсказка ввода', '占位提示词'],
    setPlaceholderDesc: ['Switch between Studio placeholder copy and host default.', 'Подсказка Studio или стандартный текст редактора.', '在 Studio 提示文案与宿主默认提示之间切换。'],
    optPlaceholderStudio: ['Studio', 'Studio', 'Studio'],
    optPlaceholderHost: ['Host', 'Редактор', '宿主默认'],
    setSmoothCaretTitle: ['Smooth Caret', 'Плавный курсор', '平滑光标'],
    setSmoothCaretDesc: ['Enable smooth gliding caret interpolation in composer.', 'Плавное скольжение курсора в поле ввода.', '在输入框中启用平滑移动的插值光标效果。'],
    setScrollBottomTitle: ['Scroll-to-Bottom', 'Прокрутка вниз', '回到底部'],
    setScrollBottomDesc: ['Inertial glide on click or native instant jump.', 'Инерционная прокрутка по клику или мгновенный переход.', '点击时采用惯性平滑滚动或原生瞬时跳转。'],
    optScrollBottomSmooth: ['Smooth', 'Плавная', '平滑'],
    optScrollBottomInstant: ['Instant', 'Мгновенная', '瞬时'],
    rowContextMenuTitle: ['Context Menu (/btw)', 'Контекстное меню (/btw)', '右键菜单 (/btw)'],
    rowContextMenuDesc: ['Right-click in chat for /btw or /compact (Shift+Right-Click for native).', 'ПКМ в диалоге для /btw и /compact (Shift+ПКМ — стандартное меню).', '在对话中右键快速调用 /btw 或 /compact（Shift+右键打开原生菜单）。'],
    setSidebarTitle: ['Sidebar Restyle', 'Оформление сайдбара', '侧边栏美化'],
    setSidebarDesc: ['Apply refined row height and hover plates to sidebar.', 'Аккуратная высота строк и подсветка в боковой панели.', '优化侧边栏行高与悬停高亮样式。'],
    setSidebarCompactTitle: ['Sidebar Compact', 'Компактный сайдбар', '紧凑侧边栏'],
    setSidebarCompactDesc: ['Tighten sidebar row height from 28px to 24px.', 'Уменьшить высоту строк боковой панели с 28px до 24px.', '将侧边栏行高从 28px 收紧至 24px。'],
    setMascotTitle: ['Mascots', 'Маскоты', '像素萌宠'],
    setMascotDesc: ['Interactive pixel companions on the composer.', 'Интерактивные пиксельные компаньоны над полем ввода.', '输入框上方的可交互像素伴侣。'],
    optMascotAll3: ['All 3', 'Все 3', '全部 3 只'],
    optMascotCrabCat: ['Crab + Cat', 'Краб + Кот', '螃蟹 + 猫咪'],
    optMascotCrab: ['Crab', 'Краб', '螃蟹'],
    optMascotCat: ['Cat', 'Кот', '猫咪'],
    optMascotOff: ['Off', 'Выкл', '关闭'],
    setTelemetryTitle: ['Telemetry Context HUD', 'Индикатор контекста', '上下文遥测栏'],
    setTelemetryDesc: ['Show context usage, token speed, and compact action in footer.', 'Контекст, скорость токенов и /compact в нижней панели.', '在底栏显示上下文占用、Token 速率与快捷 /compact 操作。'],
    setEffortSliderTitle: ['Reasoning Effort Slider', 'Слайдер глубины', '推理强度滑块'],
    setEffortSliderDesc: ['Add a reasoning effort slider inside the model selector.', 'Слайдер уровня рассуждения внутри меню модели.', '在模型选择器内集成推理强度调节滑块。'],
    setEffortMemoryTitle: ['Remember Effort Per Model', 'Память уровня по модели', '按模型记忆推理强度'],
    setEffortMemoryDesc: ['Remember last effort per model even when the slider is off.', 'Сохранять последний уровень рассуждения для каждой модели.', '即使关闭滑块，也按模型自动记住上次的推理强度。'],
    setOmniTitle: ['File & Media Viewer', 'Просмотрщик файлов', '文件与媒体预览'],
    setOmniDesc: ['Link handling, file context menu, and side-pane preview.', 'Ссылки, меню файлов и предпросмотр в боковой панели.', '链接拦截、文件右键菜单及侧边栏实时预览。'],
    setLinkTargetTitle: ['Web Link Target', 'Веб-ссылки', '网页链接打开方式'],
    setLinkTargetDesc: ['Default click target for web links (Ctrl/Cmd+Click inverts).', 'Куда открывать веб-ссылки по клику (Ctrl/Cmd — наоборот).', '点击网页链接的默认打开位置（按住 Ctrl/Cmd 点击可反向切换）。'],
    setExecVizTitle: ['Execution Visualizer', 'Визуализатор выполнения', '执行可视化器'],
    setExecVizDesc: ['Tool waterfall timeline, live swarm mini-graph, and active status spinner.', 'Таймлайн вызовов инструментов, мини-граф роя и анимированный спиннер статуса.', '工具调用瀑布流时间线、实时集群微图谱与运行状态指示器。'],
    optLinkBuiltin: ['Side Pane', 'Боковая панель', '侧边栏'],
    optLinkExternal: ['System Browser', 'Внешний браузер', '系统浏览器'],
    cfgToolbarTitle: ['Configuration Backup & Reset', 'Резервная копия и сброс', '配置备份与重置'],
    cfgToolbarHint: ['Export settings to JSON, import a backup, or reset defaults.', 'Экспорт настроек в JSON, импорт из файла или сброс.', '将设置导出为 JSON、从备份导入，或恢复默认配置。'],
    cfgExportBtn: ['Export JSON', 'Экспорт JSON', '导出 JSON'],
    cfgImportBtn: ['Import JSON', 'Импорт JSON', '导入 JSON'],
    cfgResetBtn: ['Reset Defaults', 'Сброс настроек', '恢复默认'],
    cfgExportOk: ['Exported config JSON', 'Конфигурация экспортирована', '已导出配置 JSON'],
    cfgImportOk: ['Validated and restored settings', 'Настройки проверены и применены', '配置校验通过并已恢复'],
    cfgImportErr: ['Invalid JSON or no recognized keys', 'Некорректный JSON или нет известных ключей', 'JSON 格式无效或未包含有效配置项'],
    cfgResetOk: ['Restored default settings', 'Настройки сброшены по умолчанию', '已恢复默认设置'],
    updTitle: ['Updates', 'Обновления', '版本更新'],
    updAutoOn: ['Auto: On', 'Авто: Вкл', '自动：开'],
    updAutoOff: ['Auto: Off', 'Авто: Выкл', '自动：关'],
    updCheckBtn: ['Check', 'Проверить', '检查更新'],
    updInstallBtn: ['Update', 'Обновить', '立即更新'],
    updChecking: ['Checking GitHub…', 'Проверяю GitHub…', '正在检查 GitHub…'],
    updUpToDate: ['Up to date', 'Актуальная версия', '已是最新版本'],
    updAvailable: ['Update available', 'Доступно обновление', '发现新版本'],
    updInstalling: ['Downloading & installing…', 'Скачиваю и устанавливаю…', '正在下载并安装…'],
    updApplied: ['Updated — hot-reloading…', 'Обновлено — перезагружаю…', '更新完成 — 正在热重载…'],
    updOffline: ['Updater offline', 'Апдейтер недоступен', '更新服务离线'],
    updErr: ['Update check failed', 'Ошибка проверки', '检查更新失败'],
    studioPlaceholder: ['Describe a task or ask a question', 'Опишите задачу или задайте вопрос', '描述你的任务或提出问题'],
    tabOverview: ['Overview', 'Обзор', '概览'],
    tabModels: ['Models', 'Модели', '模型'],
    kpiSessions: ['Sessions', 'Сессии', '会话数'],
    kpiCalls: ['Messages', 'Сообщения', '消息数'],
    kpiTokens: ['Total tokens', 'Всего токенов', 'Token 总量'],
    kpiDays: ['Active days', 'Активных дней', '活跃天数'],
    kpiStreak: ['Current streak', 'Текущая серия', '当前连续'],
    kpiLongestStreak: ['Longest streak', 'Лучшая серия', '最长连续'],
    kpiPeakHour: ['Peak hour', 'Пиковый час', '高峰时段'],
    kpiFavModel: ['Favorite model', 'Любимая модель', '常用模型'],
    dayShortUnit: ['d', 'д', '天'],
    cacheShort: ['Cache', 'Кэш', '缓存'],
    noModelUsage: ['No model usage data yet', 'Данных по моделям пока нет', '暂无模型用量数据'],
    sessionsUnit: ['sessions', 'сессий', '个会话'],
    subagentsUnit: ['subagents', 'субагентов', '子代理'],
    swarmBadge: ['Swarm', 'Рой', '蜂群'],
    tokensInShort: ['in', 'вх.', '入'],
    tokensOutShort: ['out', 'вых.', '出'],
    tokenUnit: ['tokens', 'токенов', 'Token'],
    showLess: ['Show less', 'Свернуть', '收起'],
    homeScopeAll: ['All', 'Все', '全部'],
    homeScopeActive: ['Current', 'Текущие', '仅当前'],
    homeScopeActiveCount: ['Active', 'Активных', '当前'],
    homeScopeArchivedCount: ['Archived', 'В архиве', '归档'],
    homeLocalOnlyTag: ['Local only', 'Локально', '仅本地'],
    homeLocalScopeNote: ['Counts saved local sessions only (excludes cloud)', 'Учитываются только локально сохранённые сессии', '仅统计本机已保存会话（不含云端）'],
    sidebarMoreLabel: ['More', 'Ещё', '更多'],
    sidebarLessLabel: ['Less', 'Скрыть', '收起'],
    effortTitle: ['Reasoning effort', 'Глубина рассуждения', '推理强度'],
    omniOpenBuiltin: ['Open in Side Pane', 'Открыть в боковой панели', '在右侧面板打开'],
    omniOpenPreview: ['Preview in Workbench', 'Предпросмотр в Workbench', '在右侧检视台预览'],
    omniOpenExternal: ['Open in Default App', 'Открыть в приложении', '使用系统默认程序打开'],
    omniOpenBrowser: ['Open in System Browser', 'Открыть в браузере', '在系统浏览器中打开'],
    omniRevealFolder: ['Reveal in Folder', 'Показать в папке', '在文件夹中显示'],
    omniInsertMention: ['Insert as @Mention', 'Вставить как @упоминание', '作为 @引用 填入输入框'],
    omniCopyLink: ['Copy Link URL', 'Копировать ссылку', '复制链接地址'],
    omniCopyAbsPath: ['Copy Absolute Path', 'Копировать полный путь', '复制绝对路径'],
    omniCopyRelPath: ['Copy Relative Path', 'Копировать относительный путь', '复制相对路径'],
    omniCopyText: ['Copy Text', 'Копировать текст', '复制文本'],
    omniZoomDiagram: ['Zoom Diagram', 'Увеличить диаграмму', '放大查看图表'],
    omniViewWorkbench: ['Workbench View', 'Вид Workbench', '检视台视图'],
    omniViewRaw: ['Raw View', 'Исходный вид', '原始视图'],
    omniViewPreview: ['Preview', 'Предпросмотр', '预览'],
    omniViewSource: ['Source', 'Исходник', '源码'],
    omniSandboxIsolated: ['Sandbox Isolated', 'Песочница', '沙盒隔离'],
    omniCopied: ['Copied', 'Скопировано', '已复制'],
    omniMermaidDiagram: ['Mermaid Diagram', 'Диаграмма Mermaid', 'Mermaid 图表'],
    omniMermaidSvg: ['Mermaid SVG', 'Mermaid SVG', 'Mermaid SVG 图表'],
    omniHintClick: ['Click', 'Клик', '单击'],
    omniHintCtrlClick: ['Ctrl+Click', 'Ctrl+клик', 'Ctrl+单击'],
    inlineDiffOpenSidebar: ['Open in Sidebar', 'Открыть в боковой панели', '在侧栏打开完整对比'],
    inlineDiffCollapse: ['Collapse', 'Свернуть', '收起'],
    inlineDiffLoading: ['Loading diff...', 'Загрузка diff...', '正在读取差异...'],
    inlineDiffBinary: ['Binary file cannot be previewed inline. Right-click to open in Sidebar.', 'Бинарный файл нельзя показать встроенно. ПКМ — открыть в боковой панели.', '二进制文件暂不支持行内预览，请右键在侧栏打开。'],
    inlineDiffNoPreview: ['Full hunk text is not cached on this step. Right-click to open full diff in Sidebar.', 'Полный diff недоступен на этом шаге. ПКМ — открыть в боковой панели.', '当前步骤暂无行内差异，请右键在侧栏打开。'],
    inlineDiffSnapshotNotice: ['Not tracked by Git · previewing current file (right-click to open full diff in Sidebar)', 'Не отслеживается Git · предпросмотр файла (ПКМ — открыть в боковой панели)', '未受 Git 追踪 · 预览当前文件内容（右键可在侧栏打开完整对比）'],
    inlineDiffLongLinesTag: ['long line', 'длинная строка', '单行长改'],
    inlineDiffMenuExpand: ['Expand inline diff', 'Развернуть inline diff', '展开行内对比'],
    inlineDiffMenuCollapse: ['Collapse inline diff', 'Свернуть inline diff', '收起行内对比'],
    inlineDiffMenuCopyPath: ['Copy file path', 'Копировать путь', '复制文件路径'],
    inlineDiffLargeExpandBtn: ['⋯ Showing key hunks · Click to open full diff in Sidebar', '⋯ Ключевые фрагменты · Нажмите, чтобы открыть полный diff', '⋯ 大文件仅节选关键片段 · 点击在右侧栏查看完整对比'],
  };

  const UI_STRINGS = { en: {}, ru: {}, zh: {} };
  for (const key of Object.keys(UI_TABLE)) {
    const row = UI_TABLE[key];
    UI_STRINGS.en[key] = row[0];
    UI_STRINGS.ru[key] = row[1] ?? row[0];
    UI_STRINGS.zh[key] = row[2] ?? row[0];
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
      norm === 'ru'
        ? `Основной ${mainPct}% · Рой ${subPct}%`
        : norm === 'zh'
          ? `主会话 ${mainPct}% · 蜂群 ${subPct}%`
          : `Main ${mainPct}% · Swarm ${subPct}%`;
    out.showMoreN = (n) =>
      norm === 'ru' ? `Показать ещё ${n}` : norm === 'zh' ? `再显示 ${n} 项` : `Show ${n} more`;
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
