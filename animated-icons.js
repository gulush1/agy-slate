(function (root, factory) {
  const api = factory();
  if (root) root.__agAnimatedIcons = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  /** Google Brand Studio 官方高饱和四色色板（亮暗双适配、零渐变 ID 冲突） */
  const GOOGLE_COLORS = Object.freeze({
    blue: '#4285F4',
    red: '#EA4335',
    yellow: '#FBBC04',
    green: '#34A853',
    coreLight: '#FFFFFF',
  });

  const esc = (v) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  function extraAttrs(attrs) {
    if (!attrs || typeof attrs !== 'object') return '';
    let out = '';
    for (const [k, v] of Object.entries(attrs)) {
      if (v != null && v !== false) out += v === true ? ` ${k}` : ` ${k}="${esc(v)}"`;
    }
    return out;
  }

  /** 正统 Google Gemini 高斯柔光四色单体星（零固定 ID 冲突） */
  const OFFICIAL_GEMINI_SPARK_D =
    'M12 1.2c.26 0 .5.19.56.43c.21.84.51 1.65.84 2.42c1.29 3.01 3.54 5.26 6.55 6.55c.77.33 1.58.63 2.42.84c.24.06.43.3.43.56c0 .26-.19.5-.43.56c-.84.21-1.65.51-2.42.84c-3.01 1.29-5.26 3.54-6.55 6.55c-.33.77-.63 1.58-.84 2.42c-.06.24-.3.43-.56.43c-.26 0-.5-.19-.56-.43c-.21-.84-.51-1.65-.84-2.42c-1.29-3.01-3.54-5.26-6.55-6.55c-.77-.33-1.58-.63-2.42-.84c-.24-.06-.43-.3-.43-.56c0-.26.19-.5.43-.56c.84-.21 1.65-.51 2.42-.84c3.01-1.29 5.26-3.54 6.55-6.55c.33-.77.63-1.58.84-2.42c.06-.24.3-.43.56-.43Z';

  function renderGoogleSparkOrbitSvg(opts = {}) {
    const size = +opts.size > 0 ? +opts.size : 16;
    const tier = String(opts.tier || 'auto').toLowerCase();
    const mono = Boolean(opts.monochrome || tier === 'fixed');
    const cls = opts.className ? ` ${esc(opts.className)}` : '';
    const xmlns = opts.xmlns ? ' xmlns="http://www.w3.org/2000/svg"' : '';
    const anim = opts.animIcon === false ? '' : ' data-anim-icon="google-spark-orbit"';

    const lock = tier === 'fixed'
      ? '<g class="ai-part-lock" opacity="0.82"><rect x="15.8" y="16.4" width="6.4" height="5.2" rx="1.3" fill="currentColor"/><path d="M17.4 16.4V15a1.6 1.6 0 0 1 3.2 0v1.4" stroke="currentColor" stroke-width="1.35" fill="none"/></g>'
      : '';

    if (mono) {
      const fillOp = tier === 'low' ? '0.45' : '0.88';
      return (
        `<svg class="ag-spark-orbit-svg${cls}"${xmlns}${anim} data-brand="antigravity" data-tier="${esc(tier)}" data-monochrome="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true"${extraAttrs(opts.attrs)}>` +
        `<g class="ai-part-spark-core"><path d="${OFFICIAL_GEMINI_SPARK_D}" fill="currentColor" fill-opacity="${fillOp}"/></g>${lock}</svg>`
      );
    }

    // 饱满四色零滤镜分层柔光：零固定 ID 冲突、零 filter:blur 光栅 pass，以多层柔和透明度叠加呈现渐变晕染
    const meshBody =
      `<path d="${OFFICIAL_GEMINI_SPARK_D}" fill="${GOOGLE_COLORS.blue}"/>` +
      `<g style="clip-path:path('${OFFICIAL_GEMINI_SPARK_D}')">` +
      `<ellipse cx="9.4" cy="4.4" rx="9.4" ry="8.4" fill="${GOOGLE_COLORS.red}" fill-opacity="0.28"/>` +
      `<ellipse cx="9.4" cy="4.4" rx="7.0" ry="6.0" fill="${GOOGLE_COLORS.red}" fill-opacity="0.46"/>` +
      `<ellipse cx="9.4" cy="4.4" rx="4.6" ry="3.8" fill="${GOOGLE_COLORS.red}" fill-opacity="0.72"/>` +
      `<ellipse cx="4.6" cy="13.2" rx="8.6" ry="7.8" fill="${GOOGLE_COLORS.yellow}" fill-opacity="0.28"/>` +
      `<ellipse cx="4.6" cy="13.2" rx="6.2" ry="5.6" fill="${GOOGLE_COLORS.yellow}" fill-opacity="0.46"/>` +
      `<ellipse cx="4.6" cy="13.2" rx="4.0" ry="3.6" fill="${GOOGLE_COLORS.yellow}" fill-opacity="0.72"/>` +
      `<ellipse cx="10.4" cy="20.2" rx="8.8" ry="7.8" fill="${GOOGLE_COLORS.green}" fill-opacity="0.28"/>` +
      `<ellipse cx="10.4" cy="20.2" rx="6.6" ry="5.6" fill="${GOOGLE_COLORS.green}" fill-opacity="0.46"/>` +
      `<ellipse cx="10.4" cy="20.2" rx="4.2" ry="3.6" fill="${GOOGLE_COLORS.green}" fill-opacity="0.72"/>` +
      `<ellipse cx="18.0" cy="10.8" rx="9.0" ry="8.4" fill="#3B82F6" fill-opacity="0.25"/>` +
      `<ellipse cx="18.0" cy="10.8" rx="6.8" ry="6.2" fill="#3B82F6" fill-opacity="0.44"/>` +
      `<ellipse cx="18.0" cy="10.8" rx="4.4" ry="3.8" fill="#3B82F6" fill-opacity="0.68"/>` +
      `</g>`;

    const xGlow = tier === 'xhigh'
      ? `<path class="ai-part-orbit-outer" d="${OFFICIAL_GEMINI_SPARK_D}" stroke="#4285F4" stroke-width="0.95" opacity="0.62" transform="scale(1.06)" style="transform-origin:12px 12px"/>`
      : '';

    return (
      `<svg class="ag-spark-orbit-svg${cls}"${xmlns}${anim} data-brand="antigravity" data-tier="${esc(tier)}" data-monochrome="false" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true"${extraAttrs(opts.attrs)}>` +
      `${xGlow}<g class="ai-part-spark-core">${meshBody}</g>${lock}</svg>`
    );
  }

  return Object.freeze({
    GOOGLE_COLORS,
    OFFICIAL_GEMINI_SPARK_D,
    renderGoogleSparkOrbitSvg,
  });
});

/* __AG_SOLAR_ICONS_START__ */
;(function(G){
  try { G.__agSolarIcons?.destroy?.(); } catch {}
  const SOLAR_VER = 5;
  const SOLAR_BODIES = {"ag-plus":"<path d=\"M5 12h14m-7-7v14\"/>","add-square-bold":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M8 12h8m-4-4v8\"/>","chat-round-line-bold":"<path d=\"M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092a10 10 0 1 0-4.777-4.719M8 12h8m-4-4v8\"/>","minus-circle-bold":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M8 12h8\"/>","ag-close":"<path d=\"M18 6L6 18M6 6l12 12\"/>","close-circle-bold":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m15 9l-6 6m0-6l6 6\"/>","ag-check":"<path d=\"M20 6L9 17l-5-5\"/>","check-circle-bold":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m16 9l-5.5 5.5L8 12\"/>","check-read-bold":"<path d=\"M18 6L7 17l-5-5m20-2l-7.5 7.5L13 16\"/>","verified-check-bold":"<path d=\"M3.85 8.62a4 4 0 0 1 4.78-4.77a4 4 0 0 1 6.74 0a4 4 0 0 1 4.78 4.78a4 4 0 0 1 0 6.74a4 4 0 0 1-4.77 4.78a4 4 0 0 1-6.75 0a4 4 0 0 1-4.78-4.77a4 4 0 0 1 0-6.76\"/><path d=\"m16 9l-5.5 5.5L8 12\"/>","ag-search":"<path d=\"m21 21l-4.34-4.34\"/><circle cx=\"11\" cy=\"11\" r=\"8\"/>","ag-hex-nut":"<path d=\"M9.671 4.136a2.34 2.34 0 0 1 4.659 0a2.34 2.34 0 0 0 3.319 1.915a2.34 2.34 0 0 1 2.33 4.033a2.34 2.34 0 0 0 0 3.831a2.34 2.34 0 0 1-2.33 4.033a2.34 2.34 0 0 0-3.319 1.915a2.34 2.34 0 0 1-4.659 0a2.34 2.34 0 0 0-3.32-1.915a2.34 2.34 0 0 1-2.33-4.033a2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>","tuning-2-bold":"<path d=\"M10 5H3m9 14H3M14 3v4m2 10v4m5-9h-9m9 7h-5m5-14h-7m-6 5v4m0-2H3\"/>","filter-bold":"<path d=\"M2 5h20M6 12h12m-9 7h6\"/>","home-2-bold":"<path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\"/><path d=\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/>","widget-4-bold":"<rect width=\"7\" height=\"9\" x=\"3\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"5\" x=\"14\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"9\" x=\"14\" y=\"12\" rx=\"1\"/><rect width=\"7\" height=\"5\" x=\"3\" y=\"16\" rx=\"1\"/>","widget-2-bold":"<path d=\"M12 22v-5m3-9V2m2 6a1 1 0 0 1 1 1v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1zM9 8V2\"/>","case-round-bold":"<path d=\"M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16\"/><rect width=\"20\" height=\"14\" x=\"2\" y=\"6\" rx=\"2\"/>","wrench-bold":"<path d=\"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z\"/>","clock-circle-bold":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 6v6l4 2\"/>","history-bold":"<path d=\"M3 12a9 9 0 1 0 9-9a9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5m4-1v5l4 2\"/>","hourglass-bold":"<path d=\"M5 22h14M5 2h14m-2 20v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2\"/>","folder-bold":"<path d=\"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z\"/>","folder-open-bold":"<path d=\"m6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2\"/>","folder-with-files-bold":"<path d=\"M10 10.5L8 13l2 2.5m4-5l2 2.5l-2 2.5\"/><path d=\"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z\"/>","add-folder-bold":"<path d=\"M12 10v6m-3-3h6m5 7a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z\"/>","document-text-bold":"<path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5M10 9H8m8 4H8m8 4H8\"/>","file-bold":"<path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"/>","documents-bold":"<path d=\"M15 2h-4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8\"/><path d=\"M16.706 2.706A2.4 2.4 0 0 0 15 2v5a1 1 0 0 0 1 1h5a2.4 2.4 0 0 0-.706-1.706zM5 7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 1.732-1\"/>","notes-bold":"<path d=\"M2 6h4m-4 4h4m-4 4h4m-4 4h4\"/><rect width=\"16\" height=\"20\" x=\"4\" y=\"2\" rx=\"2\"/><path d=\"M9.5 8h5m-5 4H16m-6.5 4H14\"/>","checklist-minimalistic-bold":"<path d=\"M13 5h8m-8 7h8m-8 7h8M3 17l2 2l4-4M3 7l2 2l4-4\"/>","book-2-bold":"<path d=\"M12 5v16m8.001-2A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2a5 5 0 0 1 4-2z\"/>","file-diff-lucide":"<path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zm3-12h6m-3 3V7M9 17h6\"/>","programming-bold":"<path d=\"M12 19h8M4 17l6-6l-6-6\"/>","code-square-bold":"<path d=\"m10 9l-3 3l3 3m4 0l3-3l-3-3\"/><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/>","code-bold":"<path d=\"m18 16l4-4l-4-4M6 8l-4 4l4 4m8.5-12l-5 16\"/>","chat-round-dots-bold":"<path d=\"M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092a10 10 0 1 0-4.777-4.719\"/>","inbox-bold":"<path d=\"M22 12h-6l-2 3h-4l-2-3H2\"/><path d=\"M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11\"/>","layers-bold":"<path d=\"M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z\"/><path d=\"M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12\"/><path d=\"M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17\"/>","box-bold":"<path d=\"M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73zm1 .27V12\"/><path d=\"M3.29 7L12 12l8.71-5M7.5 4.27l9 5.15\"/>","archive-bold":"<rect width=\"20\" height=\"5\" x=\"2\" y=\"3\" rx=\"1\"/><path d=\"M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8m-10 4h4\"/>","archive-up-bold":"<path d=\"M12 13v8m8-13v11a2 2 0 0 1-2 2h-2M4 8v11a2 2 0 0 0 2 2h2m1-5l3-3l3 3\"/><rect width=\"20\" height=\"5\" x=\"2\" y=\"3\" rx=\"1\"/>","pin-bold":"<path d=\"M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4a1 1 0 0 1 1 1z\"/>","pin-off-lucide":"<path d=\"M12 17v5m3-12.66V7a1 1 0 0 1 1-1a2 2 0 0 0 0-4H7.89M2 2l20 20M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11\"/>","bookmark-bold":"<path d=\"M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z\"/>","trash-bin-minimalistic-bold":"<path d=\"M10 11v6m4-6v6m5-11v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2\"/>","copy-bold":"<rect width=\"14\" height=\"14\" x=\"8\" y=\"8\" rx=\"2\" ry=\"2\"/><path d=\"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2\"/>","pen-new-square-bold":"<path d=\"M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7\"/><path d=\"M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z\"/>","pen-bold":"<path d=\"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4\"/>","like-bold":"<path d=\"M15 5.88L14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88M7 10v12\"/>","dislike-bold":"<path d=\"M9 18.12L10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88M17 14V2\"/>","undo-left-round-bold":"<path d=\"M9 14L4 9l5-5\"/><path d=\"M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11\"/>","restart-bold":"<path d=\"M3 12a9 9 0 1 0 9-9a9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5\"/>","refresh-bold":"<path d=\"M3 12a9 9 0 0 1 9-9a9.75 9.75 0 0 1 6.74 2.74L21 8\"/><path d=\"M21 3v5h-5m5 4a9 9 0 0 1-9 9a9.75 9.75 0 0 1-6.74-2.74L3 16\"/><path d=\"M8 16H3v5\"/>","plane-2-bold":"<path d=\"M22 12H6M3.1 5.43a1 1 0 0 1 1.28-1.35l17 7a1 1 0 0 1 0 1.84l-17 7a1 1 0 0 1-1.28-1.35l2.5-5.28a3 3 0 0 0 0-2.58z\"/>","stop-circle-bold":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><rect width=\"6\" height=\"6\" x=\"9\" y=\"9\" rx=\"1\"/>","play-bold":"<path d=\"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z\"/>","pause-bold":"<rect width=\"5\" height=\"18\" x=\"14\" y=\"3\" rx=\"1\"/><rect width=\"5\" height=\"18\" x=\"5\" y=\"3\" rx=\"1\"/>","ag-mic":"<path d=\"M12 19v3m7-12v2a7 7 0 0 1-14 0v-2\"/><rect width=\"6\" height=\"13\" x=\"9\" y=\"2\" rx=\"3\"/>","mic-off-lucide":"<path d=\"M12 19v3m3-12.66V5a3 3 0 0 0-5.68-1.33m7.63 13.28A7 7 0 0 1 5 12v-2m13.89 3.23A7 7 0 0 0 19 12v-2M2 2l20 20\"/><path d=\"M9 9v3a3 3 0 0 0 5.12 2.12\"/>","soundwave-bold":"<path d=\"M2 10v3m4-7v11m4-14v18m4-13v7m4-10v13m4-8v3\"/>","gallery-bold":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\" ry=\"2\"/><circle cx=\"9\" cy=\"9\" r=\"2\"/><path d=\"m21 15l-3.086-3.086a2 2 0 0 0-2.828 0L6 21\"/>","camera-bold":"<path d=\"M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z\"/><circle cx=\"12\" cy=\"13\" r=\"3\"/>","videocamera-bold":"<path d=\"m16 13l5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5\"/><rect width=\"14\" height=\"12\" x=\"2\" y=\"6\" rx=\"2\"/>","file-text-bold":"<path d=\"m16 6l-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551\"/>","link-bold":"<path d=\"m11 6l1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13m-5 5l-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11m3 4l6-6\"/>","download-minimalistic-bold":"<path d=\"M12 15V3m9 12v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/><path d=\"m7 10l5 5l5-5\"/>","upload-minimalistic-bold":"<path d=\"M12 3v12m5-7l-5-5l-5 5m14 7v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/>","share-bold":"<circle cx=\"18\" cy=\"5\" r=\"3\"/><circle cx=\"6\" cy=\"12\" r=\"3\"/><circle cx=\"18\" cy=\"19\" r=\"3\"/><path d=\"m8.59 13.51l6.83 3.98m-.01-10.98l-6.82 3.98\"/>","square-top-down-bold":"<path d=\"M15 3h6v6m-11 5L21 3m-3 10v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"/>","panel-right-bold":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M9 3v18\"/>","siderbar-bold":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M15 3v18\"/>","split-cols-lucide":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M12 3v18\"/>","ag-dots-v":"<circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"12\" cy=\"5\" r=\"1\"/><circle cx=\"12\" cy=\"19\" r=\"1\"/>","menu-dots-bold":"<circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"19\" cy=\"12\" r=\"1\"/><circle cx=\"5\" cy=\"12\" r=\"1\"/>","hamburger-menu-bold":"<path d=\"M4 5h16M4 12h16M4 19h16\"/>","ag-arrow-l":"<path d=\"m12 19l-7-7l7-7m7 7H5\"/>","ag-arrow-r":"<path d=\"M5 12h14m-7-7l7 7l-7 7\"/>","ag-arrow-u":"<path d=\"m5 12l7-7l7 7m-7 7V5\"/>","ag-arrow-d":"<path d=\"M12 5v14m7-7l-7 7l-7-7\"/>","chev-down":"<path d=\"m6 9l6 6l6-6\"/>","chev-up":"<path d=\"m18 15l-6-6l-6 6\"/>","chev-left":"<path d=\"m15 18l-6-6l6-6\"/>","chev-right":"<path d=\"m9 18l6-6l-6-6\"/>","bolt-bold":"<path d=\"M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z\"/>","stars-minimalistic-bold":"<path d=\"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594zM20 2v4m2-2h-4\"/><circle cx=\"4\" cy=\"20\" r=\"2\"/>","rocket-bold":"<path d=\"M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09\"/><path d=\"M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z\"/><path d=\"M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05\"/>","lightbulb-bold":"<path d=\"M15 14c.2-1 .7-1.7 1.5-2.5c1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5c.7.7 1.3 1.5 1.5 2.5m0 4h6m-5 4h4\"/>","fire-bold":"<path d=\"M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0a5 5 0 0 1 1-3a1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4\"/>","danger-triangle-bold":"<path d=\"m21.73 18l-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4m0 4h.01\"/>","danger-circle-bold":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 8v4m0 4h.01\"/>","info-circle-bold":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16v-4m0-4h.01\"/>","question-circle-bold":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5m0 4h.01\"/>","shield-warning-bold":"<path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1zm-8-5v4m0 4h.01\"/>","shield-bold":"<path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"/>","shield-check-bold":"<path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"/><path d=\"m9 12l2 2l4-4\"/>","lock-bold":"<rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\"/><path d=\"M7 11V7a5 5 0 0 1 10 0v4\"/>","lock-unlocked-bold":"<rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\"/><path d=\"M7 11V7a5 5 0 0 1 9.9-1\"/>","forbidden-circle-bold":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M4.929 4.929L19.07 19.071\"/>","eye-bold":"<path d=\"M2.062 12.348a1 1 0 0 1 0-.696a10.75 10.75 0 0 1 19.876 0a1 1 0 0 1 0 .696a10.75 10.75 0 0 1-19.876 0\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>","eye-closed-bold":"<path d=\"M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575a1 1 0 0 1 0 .696a10.8 10.8 0 0 1-1.444 2.49m-6.41-.679a3 3 0 0 1-4.242-4.242\"/><path d=\"M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151a1 1 0 0 1 0-.696a10.75 10.75 0 0 1 4.446-5.143M2 2l20 20\"/>","volume-loud-bold":"<path d=\"M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298zM16 9a5 5 0 0 1 0 6m3.364 3.364a9 9 0 0 0 0-12.728\"/>","volume-small-bold":"<path d=\"M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298zM16 9a5 5 0 0 1 0 6\"/>","volume-cross-bold":"<path d=\"M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298zm5.5 9.798l5-5m-5 0l5 5\"/>","bell-bold":"<path d=\"M10.268 21a2 2 0 0 0 3.464 0m-10.47-5.674A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326\"/>","laptop-bold":"<path d=\"M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2zm2.054 10.987H3.946\"/>","monitor-bold":"<rect width=\"20\" height=\"14\" x=\"2\" y=\"3\" rx=\"2\"/><path d=\"M8 21h8m-4-4v4\"/>","smartphone-bold":"<rect width=\"12\" height=\"20\" x=\"6\" y=\"2\" rx=\"2\" ry=\"2\"/><path d=\"M12 18h.01\"/>","keyboard-bold":"<path d=\"M10 8h.01M12 12h.01M14 8h.01M16 12h.01M18 8h.01M6 8h.01M7 16h10m-9-4h.01\"/><rect width=\"20\" height=\"16\" x=\"2\" y=\"4\" rx=\"2\"/>","mouse-bold":"<rect width=\"14\" height=\"20\" x=\"5\" y=\"2\" rx=\"7\"/><path d=\"M12 6v4\"/>","cloud-bold":"<path d=\"M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9\"/>","global-bold":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 2a14.5 14.5 0 0 0 0 20a14.5 14.5 0 0 0 0-20M2 12h20\"/>","user-bold":"<path d=\"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2\"/><circle cx=\"12\" cy=\"7\" r=\"4\"/>","palette-bold":"<path d=\"M12 22a1 1 0 0 1 0-20a10 9 0 0 1 10 9a5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z\"/><circle cx=\"13.5\" cy=\"6.5\" r=\".5\" fill=\"#000\"/><circle cx=\"17.5\" cy=\"10.5\" r=\".5\" fill=\"#000\"/><circle cx=\"6.5\" cy=\"12.5\" r=\".5\" fill=\"#000\"/><circle cx=\"8.5\" cy=\"7.5\" r=\".5\" fill=\"#000\"/>","moon-bold":"<path d=\"M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401\"/>","sun-bold":"<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41\"/>","bug-bold":"<path d=\"M12 20v-9m2-4a4 4 0 0 1 4 4v3a6 6 0 0 1-12 0v-3a4 4 0 0 1 4-4zm.12-3.12L16 2\"/><path d=\"M21 21a4 4 0 0 0-3.81-4M21 5a4 4 0 0 1-3.55 3.97M22 13h-4M3 21a4 4 0 0 1 3.81-4M3 5a4 4 0 0 0 3.55 3.97M6 13H2M8 2l1.88 1.88M9 7.13V6a3 3 0 1 1 6 0v1.13\"/>","flask-bold":"<path d=\"M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2M6.453 15h11.094M8.5 2h7\"/>","branching-paths-up-bold":"<path d=\"M15 6a9 9 0 0 0-9 9V3\"/><circle cx=\"18\" cy=\"6\" r=\"3\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/>","git-fork-lucide":"<circle cx=\"12\" cy=\"18\" r=\"3\"/><circle cx=\"6\" cy=\"6\" r=\"3\"/><circle cx=\"18\" cy=\"6\" r=\"3\"/><path d=\"M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9m6 3v3\"/>","minimalistic-magnifer-zoom-in-bold":"<circle cx=\"11\" cy=\"11\" r=\"8\"/><path d=\"m21 21l-4.35-4.35M11 8v6m-3-3h6\"/>","minimalistic-magnifer-zoom-out-bold":"<circle cx=\"11\" cy=\"11\" r=\"8\"/><path d=\"m21 21l-4.35-4.35M8 11h6\"/>","ag-expand":"<path d=\"M15 3h6v6m0-6l-7 7M3 21l7-7m-1 7H3v-6\"/>","ag-collapse":"<path d=\"m14 10l7-7m-1 7h-6V4M3 21l7-7m-6 0h6v6\"/>","chart-2-bold":"<path d=\"M3 3v16a2 2 0 0 0 2 2h16m-3-4V9m-5 8V5M8 17v-3\"/>","list-bold":"<path d=\"M3 5h.01M3 12h.01M3 19h.01M8 5h13M8 12h13M8 19h13\"/>","letter-bold":"<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8\"/>","add-circle-bold":"<path d=\"M5 12h14m-7-7v14\"/>","ag-slash-box":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"m9 15l6-6\"/>","ag-minus":"<path d=\"M5 12h14\"/>","ag-download":"<path d=\"M12 15V3m9 12v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/><path d=\"m7 10l5 5l5-5\"/>","ag-upload":"<path d=\"M12 3v12m5-7l-5-5l-5 5m14 7v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/>"};
  const SOLAR_MAP = {"add":"ag-plus","add_box":"add-square-bold","add_comment":"chat-round-line-bold","remove":"ag-minus","close":"ag-close","cancel":"close-circle-bold","check":"ag-check","check_circle":"check-circle-bold","task_alt":"check-circle-bold","done_all":"check-read-bold","verified":"verified-check-bold","search":"ag-search","find_in_page":"ag-search","manage_search":"ag-search","saved_search":"ag-search","settings":"ag-hex-nut","tune":"tuning-2-bold","filter_list":"filter-bold","home":"home-2-bold","dashboard":"widget-4-bold","dashboard_customize":"widget-4-bold","extension":"widget-2-bold","home_repair_service":"case-round-bold","work":"case-round-bold","build":"wrench-bold","handyman":"wrench-bold","schedule":"clock-circle-bold","timer":"clock-circle-bold","history":"history-bold","hourglass":"hourglass-bold","folder":"folder-bold","folder_open":"folder-open-bold","folder_code":"folder-with-files-bold","create_new_folder":"add-folder-bold","drive_folder_upload":"add-folder-bold","description":"document-text-bold","draft":"file-bold","article":"document-text-bold","docs":"documents-bold","notes":"notes-bold","receipt_long":"document-text-bold","assignment":"checklist-minimalistic-bold","article_spark":"document-text-bold","difference":"file-diff-lucide","compare_arrows":"file-diff-lucide","book":"book-2-bold","menu_book":"book-2-bold","import_contacts":"book-2-bold","terminal":"programming-bold","terminal_2":"programming-bold","code":"code-square-bold","code_blocks":"code-square-bold","code_xml":"code-bold","data_object":"code-square-bold","chat":"chat-round-dots-bold","chat_bubble":"chat-round-dots-bold","chat_add_on":"chat-round-line-bold","forum":"chat-round-dots-bold","feedback":"chat-round-line-bold","mark_chat_read":"chat-round-dots-bold","mark_chat_unread":"chat-round-dots-bold","inbox":"inbox-bold","stacks":"layers-bold","inventory_2":"box-bold","package":"box-bold","deployed_code":"box-bold","deployed_code_update":"box-bold","archive":"archive-bold","unarchive":"archive-up-bold","keep":"pin-bold","keep_off":"pin-off-lucide","bookmark":"bookmark-bold","delete":"trash-bin-minimalistic-bold","content_copy":"copy-bold","file_copy":"copy-bold","edit":"pen-new-square-bold","edit_document":"pen-new-square-bold","edit_line":"pen-bold","edit_note":"pen-new-square-bold","thumb_up":"like-bold","thumb_down":"dislike-bold","undo":"undo-left-round-bold","replay":"restart-bold","reply":"undo-left-round-bold","restart_alt":"restart-bold","refresh":"refresh-bold","cached":"refresh-bold","send":"plane-2-bold","stop_circle":"stop-circle-bold","play_arrow":"play-bold","pause":"pause-bold","mic":"ag-mic","mic_off":"mic-off-lucide","audio_spark":"soundwave-bold","image":"gallery-bold","photo_camera":"camera-bold","videocam":"videocamera-bold","attach_file":"file-text-bold","link":"link-bold","link_2":"link-bold","download":"ag-download","file_download":"ag-download","upload":"ag-upload","ios_share":"share-bold","share":"share-bold","open_in_new":"square-top-down-bold","exit_to_app":"square-top-down-bold","dock_to_right":"panel-right-bold","dock_to_left":"siderbar-bold","splitscreen":"split-cols-lucide","view_column_2":"split-cols-lucide","more_vert":"ag-dots-v","more_horiz":"menu-dots-bold","menu":"hamburger-menu-bold","arrow_back":"ag-arrow-l","arrow_forward":"ag-arrow-r","arrow_upward":"ag-arrow-u","arrow_downward":"ag-arrow-d","bolt":"bolt-bold","auto_awesome":"stars-minimalistic-bold","spark":"stars-minimalistic-bold","rocket_launch":"rocket-bold","lightbulb":"lightbulb-bold","lightbulb_2":"lightbulb-bold","speed":"fire-bold","speed_2":"fire-bold","warning":"danger-triangle-bold","error":"danger-circle-bold","info":"info-circle-bold","help":"question-circle-bold","live_help":"question-circle-bold","quiz":"question-circle-bold","gpp_maybe":"shield-warning-bold","shield":"shield-bold","shield_lock":"shield-check-bold","lock":"lock-bold","lock_open":"lock-unlocked-bold","block":"forbidden-circle-bold","priority_high":"danger-circle-bold","visibility":"eye-bold","visibility_off":"eye-closed-bold","volume_up":"volume-loud-bold","volume_down":"volume-small-bold","volume_off":"volume-cross-bold","notifications":"bell-bold","computer":"laptop-bold","monitor":"monitor-bold","smartphone":"smartphone-bold","keyboard":"keyboard-bold","mouse":"mouse-bold","cloud":"cloud-bold","language":"global-bold","person":"user-bold","palette":"palette-bold","dark_mode":"moon-bold","light_mode":"sun-bold","bug_report":"bug-bold","science":"flask-bold","commit":"branching-paths-up-bold","fork_left":"git-fork-lucide","fork_right":"git-fork-lucide","account_tree":"branching-paths-up-bold","hub":"branching-paths-up-bold","zoom_in":"minimalistic-magnifer-zoom-in-bold","zoom_out":"minimalistic-magnifer-zoom-out-bold","fullscreen":"ag-expand","open_in_full":"ag-expand","fullscreen_exit":"ag-collapse","close_fullscreen":"ag-collapse","checklist":"checklist-minimalistic-bold","ballot":"checklist-minimalistic-bold","playlist_add_check":"checklist-minimalistic-bold","bar_chart_4_bars":"chart-2-bold","format_list_bulleted":"list-bold","toc":"list-bold","alternate_email":"letter-bold","_new_chat":"add-circle-bold","_actions":"ag-slash-box","keyboard_arrow_down":"chev-down","expand_more":"chev-down","keyboard_arrow_up":"chev-up","expand_less":"chev-up","keyboard_arrow_left":"chev-left","chevron_left":"chev-left","keyboard_arrow_right":"chev-right","chevron_right":"chev-right"};
  const uriCache = Object.create(null);
  const maskCache = Object.create(null);
  const decodedSet = new Set();
  const waiters = new Map();
  function getDataUri(solarKey) {
    if (uriCache[solarKey]) return uriCache[solarKey];
    const body = SOLAR_BODIES[solarKey];
    if (!body) return "";
    const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='#000' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'>" + body + "</svg>";
    const enc = encodeURIComponent(svg).replace(/%20/g," ").replace(/%3D/g,"=").replace(/%3A/g,":").replace(/%2F/g,"/").replace(/%27/g,"'");
    const dataUri = "data:image/svg+xml," + enc;
    uriCache[solarKey] = dataUri;
    maskCache[solarKey] = "url(\"" + dataUri + "\")";
    return dataUri;
  }
  function applyWhenReady(svg, solarKey, d) {
    const dataUri = getDataUri(solarKey);
    if (!dataUri) return;
    const cssUrl = maskCache[solarKey];
    svg.__agSolarPending = solarKey;
    if (decodedSet.has(solarKey) || typeof Image !== "function") {
      svg.__agSolarD = d;
      svg.__agSolarVer = SOLAR_VER;
      svg.__agSolarPending = "";
      svg.style.setProperty("--ag-si", cssUrl);
      svg.classList.add("ag-solar-ic");
      return;
    }
    let list = waiters.get(solarKey);
    if (!list) {
      list = [[svg, d]];
      waiters.set(solarKey, list);
      const im = new Image();
      const finish = () => {
        decodedSet.add(solarKey);
        const ws = waiters.get(solarKey);
        waiters.delete(solarKey);
        if (!ws) return;
        for (let i = 0; i < ws.length; i++) {
          const [el, dd] = ws[i];
          if (el && el.isConnected && el.__agSolarPending === solarKey) {
            el.__agSolarD = dd;
            el.__agSolarVer = SOLAR_VER;
            el.__agSolarPending = "";
            el.style.setProperty("--ag-si", cssUrl);
            el.classList.add("ag-solar-ic");
          }
        }
      };
      const onReady = () => {
        (typeof im.decode === "function" ? im.decode() : Promise.resolve()).then(finish, () => {
          waiters.delete(solarKey);
        });
      };
      im.onload = onReady;
      im.onerror = () => {
        waiters.delete(solarKey);
      };
      im.src = dataUri;
      if (im.complete && im.naturalWidth > 0) {
        im.onload = null;
        onReady();
      }
      return;
    }
    list.push([svg, d]);
  }
  function fiberIconName(svg) {
    try {
      let fk = "";
      for (const k in svg) { if (k.startsWith("__reactFiber")) { fk = k; break; } }
      let f = fk ? svg[fk] : null;
      for (let i = 0; i < 6 && f; i++) {
        const nm = f.memoizedProps && f.memoizedProps.name;
        if (typeof nm === "string" && nm) return nm;
        f = f.return;
      }
    } catch {}
    return "";
  }
  function resolveCustomKey(svg) {
    const host = svg.closest ? svg.closest("[data-testid],[role=menuitem],button") : null;
    const tid = host ? host.getAttribute("data-testid") || "" : "";
    if (tid === "overview-panel-row-terminal") return "programming-bold";
    if (tid === "sidebar-add-project-button") return "add-folder-bold";
    if (tid === "toggle-maximize-pane") return "ag-expand";
    if (tid === "conversation-split-submenu" && host.querySelector("svg") === svg) return "split-cols-lucide";
    const aria = host ? host.getAttribute("aria-label") || "" : "";
    if (/maximize|expand/i.test(aria) && /pane|panel|side/i.test(aria)) return "ag-expand";
    if (/restore|collapse/i.test(aria) && /pane|panel|side/i.test(aria)) return "ag-collapse";
    if (host && host.getAttribute("role") === "menuitem" && host.querySelector("svg") === svg) {
      const txt = (host.textContent || "").trim();
      if (/^Actions$/i.test(txt)) return "ag-slash-box";
      if (/^Split$/i.test(txt)) return "split-cols-lucide";
      if (/Show in File Explorer|Reveal in/i.test(txt)) return "folder-open-bold";
    }
    return "";
  }
  function stripSolar(svg) {
    if (svg.classList.contains("ag-solar-ic")) svg.classList.remove("ag-solar-ic");
    if (svg.style.getPropertyValue("--ag-si")) svg.style.removeProperty("--ag-si");
    svg.__agSolarPending = "";
  }
  const spinHosts = new Set();
  let spinClassObs = null, observedSpinSvgs = new WeakSet();
  function disconnectSpinClassObs() {
    if (spinClassObs) {
      try { spinClassObs.disconnect(); } catch {}
    }
    observedSpinSvgs = new WeakSet();
  }
  function observeSpinSvg(svg) {
    if (typeof MutationObserver !== "function" || !svg) return;
    if (!spinClassObs) {
      spinClassObs = new MutationObserver((muts) => {
        pruneSpinHosts();
        for (let i = 0; i < muts.length; i++) {
          const t = muts[i] && muts[i].target;
          if (t && t.isConnected) patchSvg(t);
        }
      });
    }
    if (!observedSpinSvgs.has(svg)) {
      observedSpinSvgs.add(svg);
      spinClassObs.observe(svg, { attributes: true, attributeFilter: ["class"] });
    }
  }
  function syncGpuSpinSvg(svg) {
    if (!svg || !svg.classList || !svg.classList.contains("animate-spin") || svg.classList.contains("absolute")) return false;
    const p = svg.parentElement;
    if (!p || p.firstElementChild !== svg) return false;
    const pCls = typeof p.className === "string" ? p.className : (p.getAttribute && p.getAttribute("class")) || "";
    if (pCls.includes("before:")) return false;
    if (svg.closest && svg.closest("[data-testid=input-cancel-button],[data-testid=status-loading-spinner],[data-testid=step-plan],[data-testid=conversation-row-sidebar],.agy-row-status")) return false;
    if (p.getAttribute("data-ag-spin-host") !== "1") p.setAttribute("data-ag-spin-host", "1");
    spinHosts.add(p);
    observeSpinSvg(svg);
    return true;
  }
  function pruneSpinHosts() {
    if (!spinHosts.size) {
      disconnectSpinClassObs();
      return;
    }
    for (const h of spinHosts) {
      const first = h && h.isConnected ? h.firstElementChild : null;
      const alive = Boolean(first && (first.tagName === "svg" || first.tagName === "SVG") && first.classList?.contains?.("animate-spin") && !first.classList?.contains?.("absolute"));
      if (!alive) {
        try { if (h && h.getAttribute?.("data-ag-spin-host") === "1") h.removeAttribute("data-ag-spin-host"); } catch {}
        spinHosts.delete(h);
      }
    }
    if (!spinHosts.size) disconnectSpinClassObs();
  }
  function patchSvg(svg) {
    if (!svg || (svg.tagName !== "svg" && svg.tagName !== "SVG")) return;
    if (syncGpuSpinSvg(svg)) {
      stripSolar(svg);
      svg.__agSolarVer = SOLAR_VER;
      return;
    }
    if (svg.closest && svg.closest("[data-testid=app-icon-new-conversation-button],.ag-cs-model-glyph,#ag-prism-pulse-bar,[data-testid=worked-for-collapsible],[data-testid=tool-group-collapsible],[data-testid=step-plan],[data-testid=conversation-row-sidebar]")) {
      stripSolar(svg);
      svg.__agSolarVer = SOLAR_VER;
      return;
    }
    const vb = svg.getAttribute("viewBox") || "";
    const p = svg.firstElementChild;
    const d = p ? p.getAttribute("d") || "" : "";
    if (svg.__agSolarVer === SOLAR_VER && svg.__agSolarD === d && (svg.classList.contains("ag-solar-ic") || svg.__agSolarSkip)) return;
    let sk = "";
    if (vb === "0 -960 960 960") {
      const raw = fiberIconName(svg);
      if (raw) {
        const norm = raw.replace(/_(?:rounded|fill)$/i, "");
        sk = SOLAR_MAP[norm] || SOLAR_MAP[raw] || "";
        if (norm === "add" && svg.closest && svg.closest("[data-testid=new-conversation-button]")) sk = SOLAR_MAP._new_chat;
        if (norm === "dashboard_customize" && svg.closest && svg.closest("[data-testid=plugins-button]")) sk = "widget-2-bold";
      }
      if (!sk) sk = resolveCustomKey(svg);
    } else {
      sk = resolveCustomKey(svg);
    }
    if (!sk) {
      stripSolar(svg);
      svg.__agSolarD = d;
      svg.__agSolarVer = SOLAR_VER;
      svg.__agSolarSkip = true;
      return;
    }
    svg.__agSolarSkip = false;
    applyWhenReady(svg, sk, d);
  }
  const ANIM_MARK_ATTR = "data-ag-cs-anim";
  const SB_ANIM_SEL = '[data-testid="status-loading-spinner"],[data-testid="status-unread-dot"]';
  const ANIM_MARK_SEL = SB_ANIM_SEL + ',[data-testid="step-plan-item"]';
  const ANIM_SKIP_CLOSEST = ".ces-ag-section,.ag-cs-model-glyph,#ag-prism-pulse-bar,[data-ag-owned],.ag-cs-dual-stage,#ag-prism-md-modal,#ag-prism-img-lightbox,.monaco-editor,.monaco-diff-editor,.ag-cs-inline-diff-box";
  const SVG_SKIP_CLOSEST = ANIM_SKIP_CLOSEST + ',[data-testid="step-plan"],[data-testid="conversation-row-sidebar"]';
  const LEAF_SKIP_TAGS = new Set(["P", "CODE", "PRE", "BR", "HR", "LI", "TR", "TD", "TH", "STRONG", "EM", "B", "I"]);
  const trackedStepItems = new Set();
  let stepStatusObs = null, observedStepItems = new WeakSet();
  function stampAnimEl(el) {
    if (el && el.getAttribute && el.getAttribute(ANIM_MARK_ATTR) !== "1") el.setAttribute(ANIM_MARK_ATTR, "1");
  }
  function isAnimHostTid(tid) {
    return tid === "status-loading-spinner" || tid === "status-unread-dot";
  }
  function getStepItemFromShrink(el) {
    if (!el || !el.classList || !el.classList.contains("shrink-0")) return null;
    const p = el.parentElement;
    return p && p.getAttribute && p.getAttribute("data-testid") === "step-plan-item" ? p : null;
  }
  function disconnectStepStatusObs() {
    if (stepStatusObs) {
      try { stepStatusObs.disconnect(); } catch {}
    }
    observedStepItems = new WeakSet();
  }
  function findStepShrinkChild(item) {
    if (!item || !item.children) return null;
    const kids = item.children;
    for (let i = 0; i < kids.length; i++) {
      const ch = kids[i];
      if (ch && ch.classList && ch.classList.contains("shrink-0")) return ch;
    }
    return null;
  }
  function observeStepItem(item) {
    if (typeof MutationObserver !== "function" || !item) return;
    if (!stepStatusObs) {
      stepStatusObs = new MutationObserver((muts) => {
        for (let i = 0; i < muts.length; i++) {
          const t = muts[i] && muts[i].target;
          if (t && t.nodeType === 1) syncStepPlanItem(t);
        }
        pruneStepItems();
      });
    }
    if (!observedStepItems.has(item)) {
      observedStepItems.add(item);
      stepStatusObs.observe(item, { attributes: true, attributeFilter: ["data-status"] });
    }
  }
  function syncStepPlanItem(item) {
    if (!item || !item.getAttribute || item.getAttribute("data-testid") !== "step-plan-item") return;
    const shrink = findStepShrinkChild(item);
    if (item.getAttribute("data-status") === "in_progress") {
      stampAnimEl(shrink);
    } else if (shrink && shrink.hasAttribute && shrink.hasAttribute(ANIM_MARK_ATTR)) {
      shrink.removeAttribute(ANIM_MARK_ATTR);
    }
    if (item.isConnected !== false) {
      trackedStepItems.add(item);
      observeStepItem(item);
    } else {
      trackedStepItems.delete(item);
    }
  }
  function pruneStepItems() {
    if (!trackedStepItems.size) {
      disconnectStepStatusObs();
      return;
    }
    for (const item of trackedStepItems) {
      if (!item || item.isConnected === false) {
        const shrink = findStepShrinkChild(item);
        try { if (shrink && shrink.hasAttribute && shrink.hasAttribute(ANIM_MARK_ATTR)) shrink.removeAttribute(ANIM_MARK_ATTR); } catch {}
        trackedStepItems.delete(item);
      }
    }
    if (!trackedStepItems.size) disconnectStepStatusObs();
  }
  function syncSbAnimMark(el) {
    if (!el || el.nodeType !== 1 || !el.getAttribute) return;
    if (isAnimHostTid(el.getAttribute("data-testid"))) {
      stampAnimEl(el);
      return;
    }
    if (el.childElementCount > 0 && el.querySelectorAll && !LEAF_SKIP_TAGS.has(el.tagName)) {
      const list = el.querySelectorAll(SB_ANIM_SEL);
      for (let i = 0; i < list.length; i++) stampAnimEl(list[i]);
    }
  }
  function syncAnimMarks(root) {
    if (!root) return;
    if (root.nodeType === 1 && root.getAttribute) {
      const tid = root.getAttribute("data-testid");
      if (isAnimHostTid(tid)) {
        stampAnimEl(root);
      } else if (tid === "step-plan-item") {
        syncStepPlanItem(root);
      } else {
        const p = getStepItemFromShrink(root);
        if (p) syncStepPlanItem(p);
      }
    }
    if (root.querySelectorAll && (root.nodeType === 9 || root.childElementCount === undefined || root.childElementCount > 0)) {
      const list = root.querySelectorAll(ANIM_MARK_SEL);
      for (let i = 0; i < list.length; i++) {
        const el = list[i];
        if (!el || !el.getAttribute) continue;
        if (el.getAttribute("data-testid") === "step-plan-item") syncStepPlanItem(el);
        else stampAnimEl(el);
      }
    }
  }
  function scanSvgRoot(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.tagName === "svg" || root.tagName === "SVG") { patchSvg(root); return; }
    if (root.getElementsByTagName && root.getElementsByTagName("svg").length === 0) return;
    const list = root.querySelectorAll("svg[viewBox=\"0 -960 960 960\"],svg.animate-spin,[data-testid=overview-panel-row-terminal] svg,[data-testid=sidebar-add-project-button] svg,[data-testid=toggle-maximize-pane] svg,[role=menuitem] svg");
    for (let i = 0; i < list.length; i++) patchSvg(list[i]);
  }
  function scanRoot(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.tagName === "svg" || root.tagName === "SVG") { patchSvg(root); return; }
    syncAnimMarks(root);
    scanSvgRoot(root);
  }
  let obs = null, rafId = 0, pending = new Set(), cachedSbEl = null;
  function getSidebarEl() {
    if (cachedSbEl && cachedSbEl.isConnected) return cachedSbEl;
    cachedSbEl = typeof document !== "undefined" ? document.querySelector("[data-testid=\"conversation-list-sidebar\"]") : null;
    return cachedSbEl;
  }
  const isEd = (e) => Boolean(e.isContentEditable || e.getAttribute?.("contenteditable") === "true");
  function isOwnSkippedEl(el) {
    if (!el || el.nodeType !== 1 || isEd(el)) return true;
    const cl = el.classList;
    if (cl && (cl.contains("ag-cs-smooth-caret") || cl.contains("ag-v2-mascot-actor"))) return true;
    if (el.getAttribute && (el.getAttribute("data-ag-owned") === "1" || el.hasAttribute("data-ag-owned"))) return true;
    for (let p = el.parentElement, d = 0; p && d < 6; p = p.parentElement, d++) {
      const pcl = p.classList;
      if (pcl && (pcl.contains("ag-cs-smooth-caret") || pcl.contains("ag-v2-mascot-actor"))) return true;
      if (p.hasAttribute?.("data-ag-owned")) return true;
    }
    return false;
  }
  function isSidebarSkippedEl(el, sbEl) {
    if (!el || el.nodeType !== 1) return false;
    if (el.getAttribute && el.getAttribute("data-testid") === "conversation-row-sidebar") return true;
    if (sbEl && sbEl !== el && sbEl.contains && sbEl.contains(el)) {
      let cur = el;
      while (cur && cur !== sbEl) {
        if (cur.getAttribute?.("data-testid") === "conversation-row-sidebar") return true;
        if (cur.hasAttribute?.("data-index")) {
          const ftid = cur.firstElementChild?.getAttribute?.("data-testid");
          return !ftid || ftid === "conversation-row-sidebar";
        }
        cur = cur.parentElement;
      }
    }
    return false;
  }
  function isFastSkippedEl(el, sbEl) {
    return isOwnSkippedEl(el) || isSidebarSkippedEl(el, sbEl);
  }
  function isLeafTextWithoutChildren(node) {
    const tag = node.tagName;
    if (tag === "svg" || tag === "SVG") return false;
    return (LEAF_SKIP_TAGS.has(tag) && node.childElementCount === 0) || node.childElementCount === 0;
  }
  function flush() {
    rafId = 0;
    pruneSpinHosts();
    if (trackedStepItems.size) pruneStepItems();
    const items = Array.from(pending);
    pending.clear();
    for (let i = 0; i < items.length; i++) {
      const n = items[i];
      if (n && n.isConnected) scanSvgRoot(n);
    }
  }
  function queue(node, sbEl = getSidebarEl()) {
    if (!node || node.nodeType !== 1) return;
    if (isLeafTextWithoutChildren(node)) return;
    if (isFastSkippedEl(node, sbEl)) return;
    if (node.tagName !== "svg" && node.tagName !== "SVG" && node.getElementsByTagName && node.getElementsByTagName("svg").length === 0) return;
    if (node.closest && node.closest(SVG_SKIP_CLOSEST)) return;
    pending.add(node);
    if (!rafId && typeof requestAnimationFrame === "function") rafId = requestAnimationFrame(flush);
  }
  function install() {
    if (typeof document === "undefined" || !document.body) return;
    destroy();
    scanRoot(document.body);
    obs = new MutationObserver((muts) => {
      let sbEl;
      const getSb = () => (sbEl === undefined ? (sbEl = getSidebarEl()) : sbEl);
      for (let i = 0; i < muts.length; i++) {
        const m = muts[i];
        if (m.type === "childList") {
          const mt = m.target, rem = m.removedNodes;
          if (mt && mt.nodeType === 1 && isEd(mt) && (!rem || !rem.length || (!spinHosts.size && !trackedStepItems.size))) continue;
          if (spinHosts.size && rem && rem.length > 0) pruneSpinHosts();
          if (trackedStepItems.size && rem && rem.length > 0) pruneStepItems();
          const added = m.addedNodes;
          if (!added || added.length === 0) continue;
          if (mt && mt.nodeType === 1) {
            if (isOwnSkippedEl(mt)) continue;
            if (isSidebarSkippedEl(mt, getSb())) {
              for (let j = 0; j < added.length; j++) syncSbAnimMark(added[j]);
              continue;
            }
          }
          const mtStepItem = mt && mt.nodeType === 1 ? (mt.getAttribute?.("data-testid") === "step-plan-item" ? mt : getStepItemFromShrink(mt)) : null;
          if (mtStepItem) syncStepPlanItem(mtStepItem);
          const mtAnimSkip = Boolean(mt && mt.nodeType === 1 && mt.closest && mt.closest(ANIM_SKIP_CLOSEST));
          for (let j = 0; j < added.length; j++) {
            const n = added[j];
            if (!n || n.nodeType !== 1) continue;
            if (isOwnSkippedEl(n)) continue;
            if (isSidebarSkippedEl(n, getSb())) {
              syncSbAnimMark(n);
              continue;
            }
            if (!mtAnimSkip) {
              if (n.tagName === "svg" || n.tagName === "SVG") {
                if (isAnimHostTid(n.getAttribute?.("data-testid"))) stampAnimEl(n);
              } else if (n.childElementCount === 0) {
                if (!LEAF_SKIP_TAGS.has(n.tagName)) syncAnimMarks(n);
              } else if (n.tagName !== "PRE" && n.tagName !== "CODE" && !(n.matches ? n.matches(ANIM_SKIP_CLOSEST) : n.closest?.(ANIM_SKIP_CLOSEST))) {
                syncAnimMarks(n);
              }
            }
            if (isLeafTextWithoutChildren(n)) continue;
            queue(n, getSb());
          }
        } else if (m.type === "attributes") {
          const t = m.target;
          if (!t || t.nodeType !== 1 || isEd(t)) continue;
          if (m.attributeName === "d") {
            if (spinHosts.size) pruneSpinHosts();
            const p = t.parentElement;
            if (p && p.nodeType === 1 && !p.classList?.contains?.("ag-solar-ic") && !(p.__agSolarSkip === true && p.__agSolarD === t.getAttribute("d")) && !isFastSkippedEl(p, getSb())) {
              queue(p, getSb());
            }
          } else if (m.attributeName === "aria-label") {
            if (!isLeafTextWithoutChildren(t) && !isFastSkippedEl(t, getSb())) queue(t, getSb());
          }
        }
      }
      if (pending.size > 0 && typeof requestAnimationFrame !== "function") flush();
    });
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["d", "aria-label"] });
  }
  function destroy() {
    if (obs) { try { obs.disconnect(); } catch {} obs = null; }
    if (spinClassObs) { try { spinClassObs.disconnect(); } catch {} spinClassObs = null; }
    observedSpinSvgs = new WeakSet();
    if (stepStatusObs) { try { stepStatusObs.disconnect(); } catch {} stepStatusObs = null; }
    observedStepItems = new WeakSet();
    if (rafId && typeof cancelAnimationFrame === "function") { cancelAnimationFrame(rafId); rafId = 0; }
    pending.clear();
    waiters.clear();
    decodedSet.clear();
    for (const h of spinHosts) { try { h.removeAttribute("data-ag-spin-host"); } catch {} }
    spinHosts.clear();
    for (const item of trackedStepItems) {
      try {
        const shrink = findStepShrinkChild(item);
        if (shrink && shrink.hasAttribute && shrink.hasAttribute(ANIM_MARK_ATTR)) shrink.removeAttribute(ANIM_MARK_ATTR);
      } catch {}
    }
    trackedStepItems.clear();
    cachedSbEl = null;
    if (typeof document !== "undefined" && document.querySelectorAll) {
      const staleHosts = document.querySelectorAll("[data-ag-spin-host]");
      for (let i = 0; i < staleHosts.length; i++) staleHosts[i].removeAttribute("data-ag-spin-host");
      const staleAnim = document.querySelectorAll("[" + ANIM_MARK_ATTR + "]");
      for (let i = 0; i < staleAnim.length; i++) staleAnim[i].removeAttribute(ANIM_MARK_ATTR);
      const list = document.querySelectorAll("svg.ag-solar-ic,svg[style*='--ag-si']");
      for (let i = 0; i < list.length; i++) {
        const el = list[i];
        el.classList.remove("ag-solar-ic");
        el.style.removeProperty("--ag-si");
        delete el.__agSolarD;
        delete el.__agSolarVer;
        delete el.__agSolarPending;
        delete el.__agSolarSkip;
      }
    }
  }
  G.__agSolarIcons = { install, scan: scanRoot, destroy, count: Object.keys(SOLAR_BODIES).length };
})(typeof globalThis !== "undefined" ? globalThis : window);
