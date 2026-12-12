(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.__agCsI18nCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  const LANG_OPTIONS = Object.freeze([
    { id: 'auto', label: 'Auto' },
    { id: 'en', label: 'English' },
    { id: 'ru', label: 'Русский' },
    { id: 'zh', label: '简体中文' },
  ]);

  const SUPPORTED_LANG_IDS = Object.freeze(LANG_OPTIONS.map((opt) => opt.id));

  /** Normalize any locale string to 'ru', 'zh', or 'en' (returning fallback when empty or 'auto'). */
  function normalizeLanguage(lang, fallback = 'en') {
    if (typeof lang !== 'string') return fallback;
    const raw = lang.trim().toLowerCase().replace(/_/g, '-');
    if (!raw) return fallback;
    const clean = raw.split(/[.@]/)[0];
    if (!clean || clean === 'auto') return fallback;
    if (clean === 'ru' || clean.startsWith('ru-') || clean === 'russian' || clean === 'русский') return 'ru';
    if (/^(?:zh(?:$|-)|chinese$|中文$|简体中文$)/.test(clean)) return 'zh';
    return 'en';
  }

  function isCjkLanguage(lang) {
    return normalizeLanguage(lang, 'en') === 'zh';
  }

  return {
    SUPPORTED_LANG_IDS,
    LANG_OPTIONS,
    normalizeLanguage,
    isCjkLanguage,
  };
});
