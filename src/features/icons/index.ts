import { HOST_SEL, RUNNING_STATUS_SEL, isHostStreaming } from '../../core/host-dom';
import { createBrandGlyphElement, parseModelLabelInfo } from '../../core/model-meta';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';

const ICON_CLASS = 'sv2-icon';
const ICON_VAR = '--sv2-ico';
const MODEL_GLYPH_CLASS = 'sv2-model-glyph';
const THINKING_SPARK_CLASS = 'sv2-thinking-spark';
const MODEL_ROW_SEL = '[role="menuitem"], [role="option"], button';
const MODEL_ROW_RE = /orchestrator|gemini|claude|sonnet|opus|haiku|gpt|openai|\bo[134]\b|deepseek/i;
const JOB_SCAN = 'icons:scan';
const JOB_MODEL_GLYPHS = 'icons:model-glyphs';
const MUTATION_ID = 'icons:mut';
const ROUTE_ID = 'icons:route';
const STREAM_PROSE_SEL = HOST_SEL.plannerResponse;
const DOM_STREAMING_SEL = `${HOST_SEL.inputCancelButton}:not([hidden]), ${HOST_SEL.stopButton}:not([hidden]), ${HOST_SEL.conversationView} ${RUNNING_STATUS_SEL}, ${HOST_SEL.sidebarRow}[data-selected="true"] ${RUNNING_STATUS_SEL}`;
const STREAM_SCAN_THROTTLE_MS = 240;
const SYNC_SVG_BUDGET = 24;
const PREWARM_BATCH_SIZE = 16;

const SKIP_CLOSEST_SEL = `${HOST_SEL.sidebarRow},${HOST_SEL.stepPlan},${HOST_SEL.workedFor},${HOST_SEL.toolGroup},[data-testid="subagent-group-collapsible"],[data-testid="thinking-collapsible-trigger"],[data-testid="progress-updates-collapsible"],[data-testid="system-message-row"],[data-testid="browser-subagent-incoming-message-row"],[data-testid="computer-subagent-incoming-message-row"],${HOST_SEL.appIconNewConversationButton},${HOST_SEL.modelSelectorPanel},.${MODEL_GLYPH_CLASS},.${THINKING_SPARK_CLASS},#slate-v2-portal,.sv2-mascot-stage,${HOST_SEL.ctxRing},.sv2-sb-btn,.monaco-editor`;

const CANDIDATE_SEL = `svg[viewBox="0 -960 960 960"],${HOST_SEL.overviewRowTerminal} svg,${HOST_SEL.sidebarAddProjectButton} svg,${HOST_SEL.toggleMaximizePane} svg,${HOST_SEL.conversationSplitSubmenu} svg,[role="menuitem"] svg,button[aria-label*="pane" i] svg,button[aria-label*="panel" i] svg,button[aria-label*="side" i] svg`;

const CHAT_BUBBLE_D =
  'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092a10 10 0 1 0-4.777-4.719';

const ICON_BODIES: readonly string[] = [
  'M4.5 12h15M12 4.5v15',
  '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M8 12h8m-4-4v8"/>',
  `${CHAT_BUBBLE_D}M8 12h8m-4-4v8`,
  'M18 6L6 18M6 6l12 12',
  '<circle cx="12" cy="12" r="10"/><path d="m15 9l-6 6m0-6l6 6"/>',
  'M20 6L9 17l-5-5',
  '<circle cx="12" cy="12" r="10"/><path d="m16 9l-5.5 5.5L8 12"/>',
  'M18 6L7 17l-5-5m20-2l-7.5 7.5L13 16',
  'M3.85 8.62a4 4 0 0 1 4.78-4.77a4 4 0 0 1 6.74 0a4 4 0 0 1 4.78 4.78a4 4 0 0 1 0 6.74a4 4 0 0 1-4.77 4.78a4 4 0 0 1-6.75 0a4 4 0 0 1-4.78-4.77a4 4 0 0 1 0-6.76|m16 9l-5.5 5.5L8 12',
  '<path d="m21 21l-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
  '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0a2.34 2.34 0 0 0 3.319 1.915a2.34 2.34 0 0 1 2.33 4.033a2.34 2.34 0 0 0 0 3.831a2.34 2.34 0 0 1-2.33 4.033a2.34 2.34 0 0 0-3.319 1.915a2.34 2.34 0 0 1-4.659 0a2.34 2.34 0 0 0-3.32-1.915a2.34 2.34 0 0 1-2.33-4.033a2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
  'M10 5H3m9 14H3M14 3v4m2 10v4m5-9h-9m9 7h-5m5-14h-7m-6 5v4m0-2H3',
  'M2 5h20M6 12h12m-9 7h6',
  'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8|M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  'M12 21v-4m3.5-9V3m2.5 5a1 1 0 0 1 1 1v3a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5V9a1 1 0 0 1 1-1zM8.5 8V3',
  '<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
  'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z',
  '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  'M3 12a9 9 0 1 0 9-9a9.75 9.75 0 0 0-6.74 2.74L3 8|M3 3v5h5m4-1v5l4 2',
  'M5 22h14M5 2h14m-2 20v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2',
  'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
  'm6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2',
  'M10 10.5L8 13l2 2.5m4-5l2 2.5l-2 2.5|M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z',
  'M12 10v6m-3-3h6m5 7a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
  'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z|M14 2v5a1 1 0 0 0 1 1h5M10 9H8m8 4H8m8 4H8',
  'M6.5 21a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5L19.5 8.5V19a2 2 0 0 1-2 2z|M14 3v4.5a1 1 0 0 0 1 1h4.5',
  'M15 2h-4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8|M16.706 2.706A2.4 2.4 0 0 0 15 2v5a1 1 0 0 0 1 1h5a2.4 2.4 0 0 0-.706-1.706zM5 7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 1.732-1',
  '<path d="M2 6h4m-4 4h4m-4 4h4m-4 4h4"/><rect width="16" height="20" x="4" y="2" rx="2"/><path d="M9.5 8h5m-5 4H16m-6.5 4H14"/>',
  'M13 5h8m-8 7h8m-8 7h8M3 17l2 2l4-4M3 7l2 2l4-4',
  'M12 5v16m8.001-2A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2a5 5 0 0 1 4-2z',
  'M6.5 21a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5L19.5 8.5V19a2 2 0 0 1-2 2z|M9.5 10h5M12 7.5v5M9.5 16h5',
  '<rect width="18" height="18" x="3" y="3" rx="3"/><path d="m7.5 15 3-3-3-3M12.5 15h4"/>',
  '<path d="m10 9l-3 3l3 3m4 0l3-3l-3-3"/><rect width="18" height="18" x="3" y="3" rx="2"/>',
  'm18 16l4-4l-4-4M6 8l-4 4l4 4m8.5-12l-5 16',
  CHAT_BUBBLE_D,
  'M22 12h-6l-2 3h-4l-2-3H2|M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11',
  'M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z|M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12|M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17',
  'M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73zm1 .27V12|M3.29 7L12 12l8.71-5M7.5 4.27l9 5.15',
  '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8m-10 4h4"/>',
  '<path d="M12 13v8m8-13v11a2 2 0 0 1-2 2h-2M4 8v11a2 2 0 0 0 2 2h2m1-5l3-3l3 3"/><rect width="20" height="5" x="2" y="3" rx="1"/>',
  'M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4a1 1 0 0 1 1 1z',
  'M12 17v5m3-12.66V7a1 1 0 0 1 1-1a2 2 0 0 0 0-4H7.89M2 2l20 20M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11',
  'M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z',
  'M10 11v6m4-6v6m5-11v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  'M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7|M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z',
  'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4',
  'M15 5.88L14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88M7 10v12',
  'M9 18.12L10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88M17 14V2',
  'M9 14L4 9l5-5|M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11',
  'M3 12a9 9 0 1 0 9-9a9.75 9.75 0 0 0-6.74 2.74L3 8|M3 3v5h5',
  'M3 12a9 9 0 0 1 9-9a9.75 9.75 0 0 1 6.74 2.74L21 8|M21 3v5h-5m5 4a9 9 0 0 1-9 9a9.75 9.75 0 0 1-6.74-2.74L3 16|M8 16H3v5',
  'M22 12H6M3.1 5.43a1 1 0 0 1 1.28-1.35l17 7a1 1 0 0 1 0 1.84l-17 7a1 1 0 0 1-1.28-1.35l2.5-5.28a3 3 0 0 0 0-2.58z',
  '<circle cx="12" cy="12" r="10"/><rect width="6" height="6" x="9" y="9" rx="1"/>',
  'M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z',
  '<rect width="5" height="18" x="14" y="3" rx="1"/><rect width="5" height="18" x="5" y="3" rx="1"/>',
  '<path d="M12 19v3m7-12v2a7 7 0 0 1-14 0v-2"/><rect width="6" height="13" x="9" y="2" rx="3"/>',
  'M12 19v3m3-12.66V5a3 3 0 0 0-5.68-1.33m7.63 13.28A7 7 0 0 1 5 12v-2m13.89 3.23A7 7 0 0 0 19 12v-2M2 2l20 20|M9 9v3a3 3 0 0 0 5.12 2.12',
  'M2 10v3m4-7v11m4-14v18m4-13v7m4-10v13m4-8v3',
  '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15l-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/><circle cx="12" cy="13" r="3"/>',
  '<path d="m16 13l5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect width="14" height="12" x="2" y="6" rx="2"/>',
  'm16 6l-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551',
  'm11 6l1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13m-5 5l-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11m3 4l6-6',
  '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51l6.83 3.98m-.01-10.98l-6.82 3.98"/>',
  'M15 3h6v6m-11 5L21 3m-3 10v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>',
  '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>',
  '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>',
  '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  'M4 5h16M4 12h16M4 19h16',
  'm12 19l-7-7l7-7m7 7H5',
  'M5 12h14m-7-7l7 7l-7 7',
  'm5 12l7-7l7 7m-7 7V5',
  'M12 5v14m7-7l-7 7l-7-7',
  'm6 9l6 6l6-6',
  'm18 15l-6-6l-6 6',
  'm15 18l-6-6l6-6',
  'm9 18l6-6l-6-6',
  'M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z',
  '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594zM20 2v4m2-2h-4"/><circle cx="4" cy="20" r="2"/>',
  'M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09|M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z|M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05',
  'M15 14c.2-1 .7-1.7 1.5-2.5c1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5c.7.7 1.3 1.5 1.5 2.5m0 4h6m-5 4h4',
  'M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0a5 5 0 0 1 1-3a1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4',
  'm21.73 18l-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4m0 4h.01',
  '<circle cx="12" cy="12" r="10"/><path d="M12 8v4m0 4h.01"/>',
  '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4m0-4h.01"/>',
  `<g stroke-width="1.75"><path d="${CHAT_BUBBLE_D}"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3m.08 4h.01"/></g>`,
  'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1zm-8-5v4m0 4h.01',
  'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
  'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z|m9 12l2 2l4-4',
  '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
  '<circle cx="12" cy="12" r="10"/><path d="M4.929 4.929L19.07 19.071"/>',
  '<path d="M2.062 12.348a1 1 0 0 1 0-.696a10.75 10.75 0 0 1 19.876 0a1 1 0 0 1 0 .696a10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  'M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575a1 1 0 0 1 0 .696a10.8 10.8 0 0 1-1.444 2.49m-6.41-.679a3 3 0 0 1-4.242-4.242|M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151a1 1 0 0 1 0-.696a10.75 10.75 0 0 1 4.446-5.143M2 2l20 20',
  'M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298zM16 9a5 5 0 0 1 0 6m3.364 3.364a9 9 0 0 0 0-12.728',
  'M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298zM16 9a5 5 0 0 1 0 6',
  'M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298zm5.5 9.798l5-5m-5 0l5 5',
  'M10.268 21a2 2 0 0 0 3.464 0m-10.47-5.674A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326',
  'M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2zm2.054 10.987H3.946',
  '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  '<rect width="12" height="20" x="6" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
  '<path d="M10 8h.01M12 12h.01M14 8h.01M16 12h.01M18 8h.01M6 8h.01M7 16h10m-9-4h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>',
  '<rect width="14" height="20" x="5" y="2" rx="7"/><path d="M12 6v4"/>',
  'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9',
  '<circle cx="12" cy="12" r="9"/><path d="M12 3a13 13 0 0 0 0 18a13 13 0 0 0 0-18M3 12h18"/>',
  '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  '<path d="M12 22a1 1 0 0 1 0-20a10 9 0 0 1 10 9a5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".5" fill="black"/><circle cx="17.5" cy="10.5" r=".5" fill="black"/><circle cx="6.5" cy="12.5" r=".5" fill="black"/><circle cx="8.5" cy="7.5" r=".5" fill="black"/>',
  'M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401',
  '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  'M12 20v-9m2-4a4 4 0 0 1 4 4v3a6 6 0 0 1-12 0v-3a4 4 0 0 1 4-4zm.12-3.12L16 2|M21 21a4 4 0 0 0-3.81-4M21 5a4 4 0 0 1-3.55 3.97M22 13h-4M3 21a4 4 0 0 1 3.81-4M3 5a4 4 0 0 0 3.55 3.97M6 13H2M8 2l1.88 1.88M9 7.13V6a3 3 0 1 1 6 0v1.13',
  'M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2M6.453 15h11.094M8.5 2h7',
  '<path d="M15 6a9 9 0 0 0-9 9V3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/>',
  '<circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9m6 3v3"/>',
  '<circle cx="11" cy="11" r="8"/><path d="m21 21l-4.35-4.35M11 8v6m-3-3h6"/>',
  '<circle cx="11" cy="11" r="8"/><path d="m21 21l-4.35-4.35M8 11h6"/>',
  'M15 3h6v6m0-6l-7 7M3 21l7-7m-1 7H3v-6',
  'm14 10l7-7m-1 7h-6V4M3 21l7-7m-6 0h6v6',
  'M3 3v16a2 2 0 0 0 2 2h16m-3-4V9m-5 8V5M8 17v-3',
  'M3 5h.01M3 12h.01M3 19h.01M8 5h13M8 12h13M8 19h13',
  '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
  '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 15l6-6"/>',
  'M5 12h14',
  'M12 15V3m9 12v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4|m7 10l5 5l5-5',
  'M12 3v12m5-7l-5-5l-5 5m14 7v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4',
];

const ICON_ALIAS_SPEC =
  'add,_new_chat|add_box|add_comment,chat_add_on,feedback|close|cancel|check|check_circle,task_alt|done_all|verified|search,find_in_page,manage_search,saved_search|settings|tune|filter_list|home|dashboard,dashboard_customize|extension|home_repair_service,work|build,handyman|schedule,timer|history|hourglass|folder|folder_open|folder_code|create_new_folder,drive_folder_upload|description,article,receipt_long,article_spark|draft|docs|notes|assignment,checklist,ballot,playlist_add_check|book,menu_book,import_contacts|difference,compare_arrows|terminal,terminal_2|code,code_blocks,data_object|code_xml|chat,chat_bubble,forum,mark_chat_read,mark_chat_unread|inbox|stacks|inventory_2,package,deployed_code,deployed_code_update|archive|unarchive|keep|keep_off|bookmark|delete|content_copy,file_copy|edit,edit_document,edit_note|edit_line|thumb_up|thumb_down|undo,reply|replay,restart_alt|refresh,cached|send|stop_circle|play_arrow|pause|mic|mic_off|audio_spark|image|photo_camera|videocam|attach_file|link,link_2|ios_share,share|open_in_new,exit_to_app|dock_to_right|dock_to_left|splitscreen,view_column_2|more_vert|more_horiz|menu|arrow_back|arrow_forward|arrow_upward|arrow_downward|keyboard_arrow_down,expand_more|keyboard_arrow_up,expand_less|keyboard_arrow_left,chevron_left|keyboard_arrow_right,chevron_right|bolt|auto_awesome,spark|rocket_launch|lightbulb,lightbulb_2|speed,speed_2|warning|error,priority_high|info|help,live_help,quiz|gpp_maybe|shield|shield_lock|lock|lock_open|block|visibility|visibility_off|volume_up|volume_down|volume_off|notifications|computer|monitor|smartphone|keyboard|mouse|cloud|language|person|palette|dark_mode|light_mode|bug_report|science|commit,account_tree,hub|fork_left,fork_right|zoom_in|zoom_out|fullscreen,open_in_full|fullscreen_exit,close_fullscreen|bar_chart_4_bars|format_list_bulleted,toc|alternate_email|_actions|remove|download,file_download|upload';

const SOLAR_MAP = new Map<string, number>();
ICON_ALIAS_SPEC.split('|').forEach((group, idx) => {
  for (const name of group.split(',')) {
    if (name) SOLAR_MAP.set(name, idx);
  }
});

const IDX_PLUS = 0;
const IDX_WIDGET_2 = 15;
const IDX_FOLDER_OPEN = 22;
const IDX_ADD_FOLDER = 24;
const IDX_PROGRAMMING = 32;
const IDX_SPLIT_COLS = 69;
const IDX_EXPAND = 119;
const IDX_COLLAPSE = 120;
const IDX_SLASH_BOX = 124;

interface ReactFiberLike {
  memoizedProps?: { name?: unknown };
  return?: ReactFiberLike | null;
}

interface SvgIconMeta {
  d: string;
  key: number;
  pending: number;
  skip: boolean;
}

const maskCache = new Map<number, { dataUri: string; cssUrl: string }>();
const decodedKeys = new Set<number>();

function getIconMask(iconIdx: number): { dataUri: string; cssUrl: string } | null {
  const cached = maskCache.get(iconIdx);
  if (cached) return cached;
  const rawBody = ICON_BODIES[iconIdx];
  if (!rawBody) return null;
  const body = rawBody.startsWith('<')
    ? rawBody
    : rawBody
        .split('|')
        .map((d) => `<path d="${d}"/>`)
        .join('');
  const svg =
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'>" +
    body +
    '</svg>';
  const enc = encodeURIComponent(svg)
    .replace(/%20/g, ' ')
    .replace(/%3D/g, '=')
    .replace(/%3A/g, ':')
    .replace(/%2F/g, '/')
    .replace(/%27/g, "'");
  const dataUri = `data:image/svg+xml,${enc}`;
  const entry = { dataUri, cssUrl: `url("${dataUri}")` };
  maskCache.set(iconIdx, entry);
  return entry;
}

function fiberIconName(svg: SVGElement): string {
  try {
    const rec = svg as unknown as Record<string, unknown>;
    let fiber: ReactFiberLike | null = null;
    for (const k in rec) {
      if (k.startsWith('__reactFiber')) {
        fiber = (rec[k] as ReactFiberLike | null) ?? null;
        break;
      }
    }
    for (let i = 0; i < 6 && fiber; i += 1) {
      const nm = fiber.memoizedProps?.name;
      if (typeof nm === 'string' && nm.length > 0) return nm;
      fiber = fiber.return ?? null;
    }
  } catch {
    return '';
  }
  return '';
}

function resolveCustomKey(svg: SVGElement): number {
  const host = svg.closest('[data-testid],[role="menuitem"],button');
  if (!host) return -1;
  const tid = host.getAttribute('data-testid') ?? '';
  if (tid === 'overview-panel-row-terminal') return IDX_PROGRAMMING;
  if (tid === 'sidebar-add-project-button') return IDX_ADD_FOLDER;
  const aria = host.getAttribute('aria-label') ?? '';
  if (tid === 'toggle-maximize-pane') {
    return /restore|collapse/i.test(aria) ? IDX_COLLAPSE : IDX_EXPAND;
  }
  if (tid === 'conversation-split-submenu' && host.querySelector('svg') === svg) {
    return IDX_SPLIT_COLS;
  }
  if (/maximize|expand/i.test(aria) && /pane|panel|side/i.test(aria)) return IDX_EXPAND;
  if (/restore|collapse/i.test(aria) && /pane|panel|side/i.test(aria)) return IDX_COLLAPSE;
  if (host.getAttribute('role') === 'menuitem' && host.querySelector('svg') === svg) {
    const txt = (host.textContent ?? '').trim();
    if (/^Actions$/i.test(txt)) return IDX_SLASH_BOX;
    if (/^Split$/i.test(txt)) return IDX_SPLIT_COLS;
    if (/Show in File Explorer|Reveal in/i.test(txt)) return IDX_FOLDER_OPEN;
  }
  return -1;
}

function resolveSolarKey(svg: SVGElement): number {
  const vb = svg.getAttribute('viewBox') ?? '';
  if (vb === '0 -960 960 960') {
    const raw = fiberIconName(svg);
    if (raw) {
      const norm = raw.replace(/_(?:rounded|fill)$/i, '');
      let sk = SOLAR_MAP.get(norm) ?? SOLAR_MAP.get(raw) ?? -1;
      if (norm === 'add' && svg.closest(HOST_SEL.newConversationButton)) {
        sk = SOLAR_MAP.get('_new_chat') ?? IDX_PLUS;
      } else if (
        norm === 'dashboard_customize' &&
        (svg.closest(HOST_SEL.pluginsButton) || svg.closest(HOST_SEL.overviewRowPlugins))
      ) {
        sk = IDX_WIDGET_2;
      }
      if (sk >= 0) return sk;
    }
  }
  return resolveCustomKey(svg);
}

function isSvgElement(node: Node): node is SVGElement {
  return node instanceof Element && (node.tagName === 'svg' || node.tagName === 'SVG');
}

export function createIconsModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let mounted = false;
  let generation = 0;

  let unsubMutation: (() => void) | null = null;
  let unsubRoute: (() => void) | null = null;

  let meta = new WeakMap<SVGElement, SvgIconMeta>();
  let stampedModelRows = new WeakSet<Element>();
  const patched = new Set<SVGElement>();
  const injectedModelGlyphs = new Set<HTMLElement>();
  const pendingSvgs = new Set<SVGElement>();
  let fullScanPending = false;
  let scanThrottleTimer = 0;
  let prewarmTimer = 0;
  let lastScanMs = 0;
  let cachedStreaming = false;
  const waiters = new Map<number, Array<{ svg: SVGElement; d: string }>>();

  const clearScanThrottleTimer = (): void => {
    if (scanThrottleTimer !== 0) {
      window.clearTimeout(scanThrottleTimer);
      scanThrottleTimer = 0;
    }
  };

  const clearPrewarmTimer = (): void => {
    if (prewarmTimer !== 0) {
      window.clearTimeout(prewarmTimer);
      prewarmTimer = 0;
    }
  };

  const prewarmIcons = (): void => {
    clearPrewarmTimer();
    if (typeof Image !== 'function') return;
    let idx = 0;
    const reqGen = generation;
    const step = (): void => {
      prewarmTimer = 0;
      if (!mounted || reqGen !== generation) return;
      let started = 0;
      while (idx < ICON_BODIES.length && started < PREWARM_BATCH_SIZE) {
        const key = idx++;
        if (decodedKeys.has(key)) continue;
        const mask = getIconMask(key);
        if (!mask) continue;
        started += 1;
        const im = new Image();
        const done = (): void => {
          decodedKeys.add(key);
        };
        const onLoad = (): void => {
          if (typeof im.decode === 'function') {
            im.decode().then(done, done);
          } else {
            done();
          }
        };
        im.onload = onLoad;
        im.onerror = done;
        im.src = mask.dataUri;
        if (im.complete && im.naturalWidth > 0) {
          im.onload = null;
          onLoad();
        }
      }
      if (idx < ICON_BODIES.length) {
        prewarmTimer = window.setTimeout(step, 16);
      }
    };
    prewarmTimer = window.setTimeout(step, 0);
  };

  const stripSvg = (svg: SVGElement): void => {
    if (svg.classList.contains(ICON_CLASS)) {
      svg.classList.remove(ICON_CLASS);
    }
    if (svg.style.getPropertyValue(ICON_VAR)) {
      svg.style.removeProperty(ICON_VAR);
    }
    patched.delete(svg);
    meta.delete(svg);
  };

  const scanModelPanels = (): void => {
    if (!mounted) return;
    for (const glyph of injectedModelGlyphs) {
      if (!glyph.isConnected) {
        injectedModelGlyphs.delete(glyph);
      }
    }
    const panels = document.querySelectorAll<HTMLElement>(HOST_SEL.modelSelectorPanel);
    for (let i = 0; i < panels.length; i += 1) {
      const panel = panels[i];
      if (!panel) continue;
      const rows = panel.querySelectorAll<HTMLElement>(MODEL_ROW_SEL);
      for (let j = 0; j < rows.length; j += 1) {
        const row = rows[j];
        if (!row) continue;
        const nestedParent = row.parentElement?.closest(MODEL_ROW_SEL);
        if (nestedParent && panel.contains(nestedParent)) continue;
        if (stampedModelRows.has(row) && row.querySelector(`.${MODEL_GLYPH_CLASS}`)) continue;
        if (row.querySelector(`.${MODEL_GLYPH_CLASS}`)) {
          stampedModelRows.add(row);
          continue;
        }
        const label = (row.textContent ?? '').trim();
        if (!label || !MODEL_ROW_RE.test(label)) continue;
        const info = parseModelLabelInfo(label);
        const glyph = createBrandGlyphElement(info.brand, 15);
        const innerFlex = row.querySelector<HTMLElement>(':scope > .flex');
        const target = innerFlex ?? row;
        target.prepend(glyph);
        injectedModelGlyphs.add(glyph);
        stampedModelRows.add(row);
      }
    }
  };

  const scheduleModelGlyphScan = (): void => {
    if (!ctx || !mounted) return;
    ctx.scheduler.schedule({
      id: JOB_MODEL_GLYPHS,
      write: scanModelPanels,
    });
  };

  const isOnlyOwnGlyphNodes = (nodes: NodeList): boolean => {
    if (nodes.length === 0) return false;
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      if (!(n instanceof Element) || !n.classList.contains(MODEL_GLYPH_CLASS)) {
        return false;
      }
    }
    return true;
  };

  const applyMaskNow = (svg: SVGElement, key: number, d: string, cssUrl: string): void => {
    if (!svg.isConnected) return;
    if (!svg.classList.contains(ICON_CLASS)) {
      svg.classList.add(ICON_CLASS);
    }
    if (svg.style.getPropertyValue(ICON_VAR) !== cssUrl) {
      svg.style.setProperty(ICON_VAR, cssUrl);
    }
    patched.add(svg);
    meta.set(svg, { d, key, pending: -1, skip: false });
  };

  const queueIconApply = (svg: SVGElement, solarKey: number, d: string): void => {
    const mask = getIconMask(solarKey);
    if (!mask) return;
    if (decodedKeys.has(solarKey) || typeof Image !== 'function') {
      applyMaskNow(svg, solarKey, d, mask.cssUrl);
      return;
    }
    meta.set(svg, { d, key: -1, pending: solarKey, skip: false });
    const existing = waiters.get(solarKey);
    if (existing) {
      existing.push({ svg, d });
      return;
    }
    const list: Array<{ svg: SVGElement; d: string }> = [{ svg, d }];
    waiters.set(solarKey, list);
    const reqGen = generation;
    const im = new Image();
    const finish = (): void => {
      decodedKeys.add(solarKey);
      const waiting = waiters.get(solarKey);
      waiters.delete(solarKey);
      if (!mounted || reqGen !== generation || !waiting) return;
      for (let i = 0; i < waiting.length; i += 1) {
        const entry = waiting[i];
        if (!entry || !entry.svg.isConnected) continue;
        const rec = meta.get(entry.svg);
        if (rec && rec.pending === solarKey) {
          applyMaskNow(entry.svg, solarKey, entry.d, mask.cssUrl);
        }
      }
    };
    const onReady = (): void => {
      const dec = typeof im.decode === 'function' ? im.decode() : Promise.resolve();
      dec.then(finish, () => {
        waiters.delete(solarKey);
      });
    };
    im.onload = onReady;
    im.onerror = () => {
      waiters.delete(solarKey);
    };
    im.src = mask.dataUri;
    if (im.complete && im.naturalWidth > 0) {
      im.onload = null;
      onReady();
    }
  };

  const patchSvg = (svg: SVGElement): void => {
    if (!svg.isConnected) return;
    if (svg.classList.contains('animate-spin') || svg.closest(SKIP_CLOSEST_SEL)) {
      if (svg.classList.contains(ICON_CLASS)) {
        stripSvg(svg);
      }
      meta.set(svg, { d: '', key: -1, pending: -1, skip: true });
      return;
    }
    const first = svg.firstElementChild;
    const d = first?.getAttribute('d') ?? '';
    const prev = meta.get(svg);
    if (prev && prev.d === d && ((prev.key >= 0 && svg.classList.contains(ICON_CLASS)) || prev.skip)) {
      return;
    }
    const solarKey = resolveSolarKey(svg);
    if (solarKey < 0) {
      if (svg.classList.contains(ICON_CLASS)) {
        stripSvg(svg);
      }
      meta.set(svg, { d, key: -1, pending: -1, skip: true });
      return;
    }
    queueIconApply(svg, solarKey, d);
  };

  const collectCandidateSvgs = (root: Element, overflowRef: { overflow: boolean }): void => {
    if (overflowRef.overflow || !root.isConnected) return;
    if (isSvgElement(root)) {
      if (root.matches(CANDIDATE_SEL)) {
        if (pendingSvgs.size >= SYNC_SVG_BUDGET) {
          overflowRef.overflow = true;
          fullScanPending = true;
          pendingSvgs.clear();
        } else {
          pendingSvgs.add(root);
        }
      }
      return;
    }
    const rawSvgs = root.getElementsByTagName('svg');
    if (rawSvgs.length === 0) return;
    if (pendingSvgs.size + rawSvgs.length > SYNC_SVG_BUDGET) {
      overflowRef.overflow = true;
      fullScanPending = true;
      pendingSvgs.clear();
      return;
    }
    const list = root.querySelectorAll<SVGElement>(CANDIDATE_SEL);
    for (let i = 0; i < list.length; i += 1) {
      const svg = list[i];
      if (svg && !svg.closest(SKIP_CLOSEST_SEL)) {
        pendingSvgs.add(svg);
      }
    }
  };

  const runScheduledScan = (): void => {
    if (!ctx || !mounted || (!fullScanPending && pendingSvgs.size === 0)) return;
    lastScanMs = Date.now();
    ctx.scheduler.schedule<boolean>({
      id: JOB_SCAN,
      read: () => isHostStreaming(),
      write: (streamingNow) => {
        cachedStreaming = Boolean(streamingNow);
        if (!mounted) return;
        if (fullScanPending) {
          fullScanPending = false;
          pendingSvgs.clear();
          if (!document.body) return;
          const list = document.body.querySelectorAll<SVGElement>(CANDIDATE_SEL);
          for (let i = 0; i < list.length; i += 1) {
            const svg = list[i];
            if (svg) patchSvg(svg);
          }
          return;
        }
        if (pendingSvgs.size === 0) return;
        const batch = Array.from(pendingSvgs);
        pendingSvgs.clear();
        for (let i = 0; i < batch.length; i += 1) {
          const svg = batch[i];
          if (svg) patchSvg(svg);
        }
      },
    });
  };

  const requestIconScan = (forceImmediate = false): void => {
    if (!ctx || !mounted || (!fullScanPending && pendingSvgs.size === 0)) return;
    if (forceImmediate) {
      clearScanThrottleTimer();
      runScheduledScan();
      return;
    }
    const elapsed = Date.now() - lastScanMs;
    if (elapsed >= STREAM_SCAN_THROTTLE_MS) {
      clearScanThrottleTimer();
      runScheduledScan();
      return;
    }
    const streamingActive = cachedStreaming || document.querySelector(DOM_STREAMING_SEL) !== null;
    if (!streamingActive) {
      clearScanThrottleTimer();
      runScheduledScan();
      return;
    }
    if (scanThrottleTimer === 0) {
      scanThrottleTimer = window.setTimeout(() => {
        scanThrottleTimer = 0;
        if (mounted && (fullScanPending || pendingSvgs.size > 0)) {
          runScheduledScan();
        }
      }, Math.max(16, STREAM_SCAN_THROTTLE_MS - elapsed));
    }
  };

  const enqueueFullScan = (): void => {
    if (!mounted || !document.body) return;
    fullScanPending = true;
    pendingSvgs.clear();
    requestIconScan(true);
    scheduleModelGlyphScan();
  };

  const addedNodeTouchesModelPanel = (node: Element): boolean =>
    node.matches(HOST_SEL.modelSelectorPanel) ||
    node.closest(HOST_SEL.modelSelectorPanel) !== null ||
    node.querySelector(HOST_SEL.modelSelectorPanel) !== null;

  const handleMutations = (records: readonly MutationRecord[]): void => {
    if (!mounted) return;
    if (records.length > 48) {
      fullScanPending = true;
      pendingSvgs.clear();
      requestIconScan(false);
      if (document.querySelector(HOST_SEL.modelSelectorPanel) !== null) {
        scanModelPanels();
      }
      return;
    }
    let shouldScanModels = false;
    const state = { overflow: false };
    for (let i = 0; i < records.length; i += 1) {
      if (state.overflow && shouldScanModels) break;
      const record = records[i];
      if (!record) continue;
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (!target) continue;
      if (target.closest(STREAM_PROSE_SEL) !== null) continue;
      const inViewport = target.closest(HOST_SEL.autoscrollViewport) !== null;

      if (record.type === 'childList') {
        if (record.removedNodes.length === 0 && isOnlyOwnGlyphNodes(record.addedNodes)) {
          continue;
        }
        if (
          !inViewport &&
          !shouldScanModels &&
          (target.matches(HOST_SEL.modelSelectorPanel) ||
            target.closest(HOST_SEL.modelSelectorPanel) !== null)
        ) {
          shouldScanModels = true;
        }
        if (state.overflow && (inViewport || shouldScanModels)) continue;
        if (!state.overflow && isSvgElement(target) && target.closest(SKIP_CLOSEST_SEL) === null) {
          collectCandidateSvgs(target, state);
        }
        for (let j = 0; j < record.addedNodes.length; j += 1) {
          if (state.overflow && (inViewport || shouldScanModels)) break;
          const node = record.addedNodes[j];
          if (!(node instanceof Element)) continue;
          if (!inViewport && !shouldScanModels && addedNodeTouchesModelPanel(node)) {
            shouldScanModels = true;
          }
          if (state.overflow) {
            if (inViewport || shouldScanModels) break;
            continue;
          }
          if (node.closest(STREAM_PROSE_SEL) !== null || node.closest(SKIP_CLOSEST_SEL) !== null) {
            continue;
          }
          collectCandidateSvgs(node, state);
        }
      } else if (record.type === 'attributes') {
        if (
          !inViewport &&
          !shouldScanModels &&
          (record.attributeName === 'data-popup-open' ||
            target.matches(HOST_SEL.modelSelectorPanel) ||
            target.closest(HOST_SEL.modelSelectorPanel) !== null)
        ) {
          shouldScanModels = true;
        }
        if (state.overflow) continue;
        if (target.closest(SKIP_CLOSEST_SEL)) continue;
        if (isSvgElement(target) || target.matches(HOST_SEL.toggleMaximizePane)) {
          collectCandidateSvgs(target, state);
        }
      }
    }
    if (!state.overflow && pendingSvgs.size > 0) {
      const batch = Array.from(pendingSvgs);
      pendingSvgs.clear();
      for (let i = 0; i < batch.length; i += 1) {
        const svg = batch[i];
        if (svg) patchSvg(svg);
      }
    }
    if (fullScanPending) {
      requestIconScan(false);
    }
    if (shouldScanModels) {
      scanModelPanels();
    }
  };

  return {
    id: 'icons',

    isEnabled(config: SlateConfig): boolean {
      return config.icons;
    },

    mount(nextCtx: RuntimeContext): void {
      if (mounted) return;
      ctx = nextCtx;
      mounted = true;
      generation += 1;
      enqueueFullScan();
      prewarmIcons();
      unsubMutation = nextCtx.scheduler.onMutation(MUTATION_ID, handleMutations);
      unsubRoute = nextCtx.scheduler.onRouteChange(ROUTE_ID, enqueueFullScan);
    },

    update(): void {
      if (!mounted) return;
      enqueueFullScan();
    },

    destroy(): void {
      if (!mounted) return;
      mounted = false;
      generation += 1;
      clearScanThrottleTimer();
      clearPrewarmTimer();
      unsubMutation?.();
      unsubMutation = null;
      unsubRoute?.();
      unsubRoute = null;
      ctx?.scheduler.cancel(JOB_SCAN);
      ctx?.scheduler.cancel(JOB_MODEL_GLYPHS);
      pendingSvgs.clear();
      fullScanPending = false;
      lastScanMs = 0;
      cachedStreaming = false;
      waiters.clear();
      for (const glyph of injectedModelGlyphs) {
        glyph.remove();
      }
      injectedModelGlyphs.clear();
      const leftoverGlyphs = document.querySelectorAll<HTMLElement>(
        `${HOST_SEL.modelSelectorPanel} .${MODEL_GLYPH_CLASS}:not(.${THINKING_SPARK_CLASS})`,
      );
      for (let i = 0; i < leftoverGlyphs.length; i += 1) {
        leftoverGlyphs[i]?.remove();
      }
      stampedModelRows = new WeakSet<Element>();
      for (const svg of patched) {
        stripSvg(svg);
      }
      const leftover = document.querySelectorAll<SVGElement>(`svg.${ICON_CLASS}`);
      for (let i = 0; i < leftover.length; i += 1) {
        const svg = leftover[i];
        if (svg) stripSvg(svg);
      }
      patched.clear();
      meta = new WeakMap<SVGElement, SvgIconMeta>();
      ctx = null;
    },
  };
}
