'use strict';

/**
 * Single Source of Truth for Slate (agy-slate) runtime modules, deployment files,
 * preserved user-data entries, and live CDP delivery channels.
 */

const CH1_RUNTIME_PARTS = Object.freeze([
  'usage-core.js',
  'i18n-core.js',
  'animated-icons.js',
  'model-glyph-crystal.js',
  'smooth-caret.js',
  'context-menu-btw.js',
  'stream-choreography.js',
  'host-workbench-enhancer.js',
  'vendor/pulse-dashboard/inline-fallback.js',
  'pulse-vial-bridge.js',
  'vendor/effort-slider/slider-coexist.js',
  'ui-runtime.js',
]);

const DEFERRED_ROOT_MODULES = Object.freeze([
  'dual-mascot-rig.js',
  'settings-panel.js',
  'home-studio-panel.js',
  'i18n-locales.js',
  'md-reader.js',
  'chat-exec-viz.js',
  'memory-panel.js',
]);

const SYNC_ROOT_FILES = Object.freeze(
  Array.from(
    new Set([
      'plugin.json',
      'package.json',
      'cdp.js',
      'inject.js',
      'remove.js',
      'style.css',
      'config.example.json',
      'LICENSE',
      'NOTICE',
      'THIRD_PARTY_NOTICES.md',
      'README.md',
      'README.zh-CN.md',
      'inject.bat',
      'watch.bat',
      'remove.bat',
      ...DEFERRED_ROOT_MODULES,
      ...CH1_RUNTIME_PARTS.filter((part) => !part.includes('/')),
    ])
  )
);

const SYNC_DIRS = Object.freeze(['lib', 'assets', 'vendor', 'sidecars']);

const PRESERVED_TARGET_ENTRIES = Object.freeze([
  'config.json',
  '.daemon.pid',
  '.watch.pid',
  'repo-meta.json',
  'updater-state.json',
  'telemetry',
  'conversations_archive',
  'prism-knowledge-space',
]);

const LIVE_CHANNELS = Object.freeze([
  'main',
  'omni',
  'inlineDiff',
  'settings',
  'mascot',
  'homeStudio',
  'mdReader',
  'chatExecViz',
  'memoryPanel',
]);

module.exports = Object.freeze({
  CH1_RUNTIME_PARTS,
  DEFERRED_ROOT_MODULES,
  SYNC_ROOT_FILES,
  SYNC_DIRS,
  PRESERVED_TARGET_ENTRIES,
  LIVE_CHANNELS,
});
