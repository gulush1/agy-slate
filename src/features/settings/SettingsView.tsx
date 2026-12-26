import { useEffect, useRef, useState } from 'preact/hooks';
import type { BridgeClient } from '../../core/bridge-client';
import {
  DEFAULT_CONFIG,
  sanitizeConfig,
  sanitizeConfigPatch,
  type ChatFont,
  type CornerStyle,
  type DensityScale,
  type HomeLayout,
  type LinkTarget,
  type MascotSpecies,
  type SlateConfig,
  type UiLanguage,
} from '../../shared/config';
import { resolveLanguage, t, type ResolvedLang } from '../../shared/i18n';
import type { UpdaterStatusSnapshot } from '../../shared/protocol';
import type { ToastTone } from '../../ui/portal';
import {
  Badge,
  Button,
  Card,
  Dialog,
  Divider,
  InlineActions,
  MetaText,
  Row,
  Section,
  Segmented,
  Stack,
  Switch,
  Tabs,
  TextArea,
} from '../../ui/kit';
import type { SegmentedOption, TabItem } from '../../ui/kit';

export interface SettingsContentProps {
  config: SlateConfig;
  lang: ResolvedLang;
  bridge?: BridgeClient;
  onUpdate: (patch: Partial<SlateConfig>) => void;
  onNotify?: (message: string, tone?: ToastTone) => void;
}

export interface SettingsModalViewProps {
  config: SlateConfig;
  lang?: ResolvedLang;
  bridge?: BridgeClient;
  onUpdate: (patch: Partial<SlateConfig>) => void;
  onNotify?: (message: string, tone?: ToastTone) => void;
  onClose: () => void;
}

export interface SettingsInlineCardProps {
  config: SlateConfig;
  lang: ResolvedLang;
  version: string;
  bridge?: BridgeClient;
  defaultExpanded?: boolean;
  onUpdate: (patch: Partial<SlateConfig>) => void;
  onNotify?: (message: string, tone?: ToastTone) => void;
}

type SettingsTab = 'appearance' | 'workspace' | 'modules' | 'config';

const MODULE_KEYS = [
  'icons',
  'pulse',
  'contextMenu',
  'mdReader',
  'workbench',
  'execViz',
  'memory',
] as const;

const MASCOT_IDS: ReadonlyArray<MascotSpecies> = ['c', 'k', 'w'];

function toggleMascot(current: ReadonlyArray<MascotSpecies>, id: MascotSpecies): MascotSpecies[] {
  const active = new Set<MascotSpecies>(current);
  if (active.has(id)) {
    active.delete(id);
  } else {
    active.add(id);
  }
  return MASCOT_IDS.filter((species) => active.has(species));
}

function SlateMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="4" width="7.5" height="3" rx="1.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
      <circle cx="12.5" cy="5.5" r="1.5" fill="currentColor" />
      <circle cx="3.5" cy="10.5" r="1.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
      <rect x="6.5" y="9" width="7.5" height="3" rx="1.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
    </svg>
  );
}

function ChevronMark({ expanded }: { expanded: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      style={{
        flex: '0 0 auto',
        color: 'var(--sl-fg-muted)',
        transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
        transition: 'transform var(--sl-dur-fast) var(--sl-ease)',
      }}
    >
      <path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

function buildSummary(config: SlateConfig, lang: ResolvedLang): string {
  const densityLabel =
    config.density === 'compact'
      ? t(lang, 'settings.density.compact')
      : config.density === 'spacious'
        ? t(lang, 'settings.density.spacious')
        : t(lang, 'settings.density.balanced');
  const fontLabel =
    config.chatFont === 'serif' ? t(lang, 'settings.font.serif') : t(lang, 'settings.font.sans');
  let active = 0;
  for (const key of MODULE_KEYS) {
    if (config[key]) active += 1;
  }
  return `${densityLabel} · ${fontLabel} · ${active}/${MODULE_KEYS.length}`;
}

function fmtVer(ver: string): string {
  return ver.startsWith('v') ? ver : `v${ver}`;
}

export function SettingsContent({ config, lang, bridge, onUpdate, onNotify }: SettingsContentProps) {
  const [tab, setTab] = useState<SettingsTab>('appearance');
  const [jsonDraft, setJsonDraft] = useState('');
  const [updater, setUpdater] = useState<UpdaterStatusSnapshot | null>(null);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [updateErr, setUpdateErr] = useState<string | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    if (bridge) {
      void bridge.getUpdaterStatus().then((res) => {
        if (!aliveRef.current) return;
        if (res.ok && res.data) {
          setUpdater(res.data);
          if (res.data.error) setUpdateErr(res.data.error);
        }
      });
    }
    return () => {
      aliveRef.current = false;
    };
  }, [bridge]);

  const tabItems: ReadonlyArray<TabItem<SettingsTab>> = [
    { id: 'appearance', label: t(lang, 'settings.tab.appearance') },
    { id: 'workspace', label: t(lang, 'settings.tab.workspace') },
    { id: 'modules', label: t(lang, 'settings.tab.modules') },
    { id: 'config', label: t(lang, 'settings.tab.config') },
  ];

  const fontOptions: ReadonlyArray<SegmentedOption<ChatFont>> = [
    { value: 'serif', label: t(lang, 'settings.font.serif') },
    { value: 'sans', label: t(lang, 'settings.font.sans') },
  ];

  const densityOptions: ReadonlyArray<SegmentedOption<DensityScale>> = [
    { value: 'compact', label: t(lang, 'settings.density.compact') },
    { value: 'comfortable', label: t(lang, 'settings.density.balanced') },
    { value: 'spacious', label: t(lang, 'settings.density.spacious') },
  ];

  const cornerOptions: ReadonlyArray<SegmentedOption<CornerStyle>> = [
    { value: 'sharp', label: t(lang, 'settings.corners.sharp') },
    { value: 'balanced', label: t(lang, 'settings.corners.balanced') },
    { value: 'soft', label: t(lang, 'settings.corners.soft') },
  ];

  const homeOptions: ReadonlyArray<SegmentedOption<HomeLayout>> = [
    { value: 'studio', label: t(lang, 'settings.home.studio') },
    { value: 'classic', label: t(lang, 'settings.home.classic') },
    { value: 'off', label: t(lang, 'settings.home.off') },
  ];

  const languageOptions: ReadonlyArray<SegmentedOption<UiLanguage>> = [
    { value: 'auto', label: t(lang, 'settings.language.auto') },
    { value: 'en', label: t(lang, 'settings.language.en') },
    { value: 'ru', label: t(lang, 'settings.language.ru') },
    { value: 'zh', label: t(lang, 'settings.language.zh') },
  ];

  const linkTargetOptions: ReadonlyArray<SegmentedOption<LinkTarget>> = [
    { value: 'builtin', label: t(lang, 'settings.linkTarget.builtin') },
    { value: 'external', label: t(lang, 'settings.linkTarget.external') },
  ];

  const handleExport = (): void => {
    const serialized = JSON.stringify(sanitizeConfig(config), null, 2);
    setJsonDraft(serialized);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(serialized).then(
        () => {
          onNotify?.(t(lang, 'settings.exportCopied'), 'success');
        },
        () => {
          onNotify?.(t(lang, 'settings.export'), 'neutral');
        },
      );
      return;
    }
    onNotify?.(t(lang, 'settings.export'), 'neutral');
  };

  const handleImport = (): void => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonDraft);
    } catch {
      onNotify?.(t(lang, 'settings.importInvalid'), 'danger');
      return;
    }
    const patch = sanitizeConfigPatch(parsed);
    if (Object.keys(patch).length === 0) {
      onNotify?.(t(lang, 'settings.importInvalid'), 'warning');
      return;
    }
    onUpdate(patch);
    onNotify?.(t(lang, 'settings.importApplied'), 'success');
  };

  const handleReset = (): void => {
    const defaults: SlateConfig = {
      ...DEFAULT_CONFIG,
      mascots: [...DEFAULT_CONFIG.mascots],
    };
    onUpdate(defaults);
    setJsonDraft(JSON.stringify(defaults, null, 2));
    onNotify?.(t(lang, 'settings.resetDone'), 'success');
  };

  const handleCheckUpdate = (): void => {
    if (!bridge || checking || applying) return;
    setChecking(true);
    setUpdateErr(null);
    void bridge.checkUpdater(true).then((res) => {
      if (!aliveRef.current) return;
      if (res.ok && res.data) {
        setUpdater(res.data);
        if (res.data.error) setUpdateErr(res.data.error);
      } else {
        const msg = res.error || t(lang, 'settings.updateFailed');
        setUpdateErr(msg);
        onNotify?.(msg, 'danger');
      }
      setChecking(false);
    });
  };

  const handleApplyUpdate = (): void => {
    if (!bridge || applying || checking) return;
    setApplying(true);
    setUpdateErr(null);
    void bridge.applyUpdate().then((res) => {
      if (!aliveRef.current) return;
      if (res.ok && res.data?.ok) {
        if (res.data.applying) {
          setUpdater((prev) => (prev ? { ...prev, applying: true, error: null } : prev));
        } else {
          setApplying(false);
        }
      } else {
        const msg = res.data?.error || res.error || t(lang, 'settings.updateFailed');
        setUpdateErr(msg);
        setApplying(false);
        onNotify?.(msg, 'danger');
      }
    });
  };

  const sidebarCompactDisabled = !config.sidebarPolish;
  const linkTargetDisabled = !config.mdReader;
  const curVer = updater?.currentVersion ? fmtVer(updater.currentVersion) : '';
  const nextVer = updater?.latestVersion ? fmtVer(updater.latestVersion) : '';
  const canInstall = Boolean(updater?.updateAvailable && updater.latestVersion);
  const busy = Boolean(checking || applying || updater?.checking || updater?.applying);
  const errText = updateErr || updater?.error || '';
  const updateStatusLabel = errText
    ? curVer ? `${curVer} · ${errText}` : errText
    : canInstall
      ? t(lang, 'settings.updateReady', { from: curVer || '—', to: nextVer })
      : curVer
        ? `${curVer} · ${t(lang, 'settings.upToDate')}`
        : t(lang, 'settings.upToDate');
  const updateActionLabel = applying || updater?.applying
    ? t(lang, 'settings.installing')
    : canInstall
      ? t(lang, 'settings.installUpdate', { v: nextVer })
      : checking || updater?.checking
        ? t(lang, 'settings.checking')
        : t(lang, 'settings.checkUpdates');

  return (
    <Stack gap="sm">
      <Tabs value={tab} items={tabItems} onChange={setTab} />

      {tab === 'appearance' ? (
        <Stack gap="sm">
          <Card>
            <Row
              label={t(lang, 'settings.theme.title')}
              description={t(lang, 'settings.nativeInherit')}
            />
          </Card>

          <Section title={t(lang, 'settings.tab.appearance')}>
            <Row
              label={t(lang, 'settings.font')}
              trailing={(
                <Segmented
                  value={config.chatFont}
                  options={fontOptions}
                  onChange={(chatFont) => onUpdate({ chatFont })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.density')}
              trailing={(
                <Segmented
                  value={config.density}
                  options={densityOptions}
                  onChange={(density) => onUpdate({ density })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.corners')}
              trailing={(
                <Segmented
                  value={config.cornerStyle}
                  options={cornerOptions}
                  onChange={(cornerStyle) => onUpdate({ cornerStyle })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.home')}
              trailing={(
                <Segmented
                  value={config.homeLayout}
                  options={homeOptions}
                  onChange={(homeLayout) => onUpdate({ homeLayout })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.language')}
              trailing={(
                <Segmented
                  value={config.language}
                  options={languageOptions}
                  onChange={(language) => onUpdate({ language })}
                />
              )}
            />
          </Section>
        </Stack>
      ) : null}

      {tab === 'workspace' ? (
        <Stack gap="sm">
          <Section title={t(lang, 'settings.tab.workspace')}>
            <Row
              label={t(lang, 'settings.claudeComposer')}
              trailing={(
                <Switch
                  checked={config.claudeComposer}
                  label={t(lang, 'settings.claudeComposer')}
                  onChange={(claudeComposer) => onUpdate({ claudeComposer })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.alwaysOpenChat')}
              trailing={(
                <Switch
                  checked={config.alwaysOpenChat}
                  label={t(lang, 'settings.alwaysOpenChat')}
                  onChange={(alwaysOpenChat) => onUpdate({ alwaysOpenChat })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.flatOverview')}
              trailing={(
                <Switch
                  checked={config.flatOverview}
                  label={t(lang, 'settings.flatOverview')}
                  onChange={(flatOverview) => onUpdate({ flatOverview })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.sidebarPolish')}
              trailing={(
                <Switch
                  checked={config.sidebarPolish}
                  label={t(lang, 'settings.sidebarPolish')}
                  onChange={(sidebarPolish) => onUpdate({ sidebarPolish })}
                />
              )}
            />
            <div style={sidebarCompactDisabled ? { opacity: 0.52 } : undefined}>
              <Row
                label={t(lang, 'settings.sidebarCompact')}
                trailing={(
                  <Switch
                    checked={config.sidebarCompact}
                    disabled={sidebarCompactDisabled}
                    label={t(lang, 'settings.sidebarCompact')}
                    onChange={(sidebarCompact) => onUpdate({ sidebarCompact })}
                  />
                )}
              />
            </div>

            <Divider />

            <Row
              label={t(lang, 'settings.cleanTables')}
              trailing={(
                <Switch
                  checked={config.cleanTables}
                  label={t(lang, 'settings.cleanTables')}
                  onChange={(cleanTables) => onUpdate({ cleanTables })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.suppressFocusRing')}
              trailing={(
                <Switch
                  checked={config.suppressFocusRing}
                  label={t(lang, 'settings.suppressFocusRing')}
                  onChange={(suppressFocusRing) => onUpdate({ suppressFocusRing })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.perfGuard')}
              trailing={(
                <Switch
                  checked={config.perfGuard}
                  label={t(lang, 'settings.perfGuard')}
                  onChange={(perfGuard) => onUpdate({ perfGuard })}
                />
              )}
            />

            <Divider />

            <Row
              label={t(lang, 'settings.mascots')}
              trailing={(
                <InlineActions>
                  {MASCOT_IDS.map((id) => {
                    const active = config.mascots.includes(id);
                    return (
                      <Button
                        key={id}
                        size="sm"
                        variant={active ? 'primary' : 'secondary'}
                        pressed={active}
                        onClick={() => onUpdate({ mascots: toggleMascot(config.mascots, id) })}
                      >
                        {t(lang, `settings.mascots.${id}`)}
                      </Button>
                    );
                  })}
                </InlineActions>
              )}
            />
          </Section>
        </Stack>
      ) : null}

      {tab === 'modules' ? (
        <Stack gap="sm">
          <Section title={t(lang, 'settings.tab.modules')}>
            <Row
              label={t(lang, 'settings.icons')}
              trailing={(
                <Switch
                  checked={config.icons}
                  label={t(lang, 'settings.icons')}
                  onChange={(icons) => onUpdate({ icons })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.pulse')}
              trailing={(
                <Switch
                  checked={config.pulse}
                  label={t(lang, 'settings.pulse')}
                  onChange={(pulse) => onUpdate({ pulse })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.contextMenu')}
              trailing={(
                <Switch
                  checked={config.contextMenu}
                  label={t(lang, 'settings.contextMenu')}
                  onChange={(contextMenu) => onUpdate({ contextMenu })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.mdReader')}
              trailing={(
                <Switch
                  checked={config.mdReader}
                  label={t(lang, 'settings.mdReader')}
                  onChange={(mdReader) => onUpdate({ mdReader })}
                />
              )}
            />
            <div style={linkTargetDisabled ? { opacity: 0.52 } : undefined}>
              <Row
                label={t(lang, 'settings.linkTarget')}
                trailing={(
                  <Segmented
                    value={config.linkTarget}
                    options={linkTargetOptions}
                    disabled={linkTargetDisabled}
                    onChange={(linkTarget) => onUpdate({ linkTarget })}
                  />
                )}
              />
            </div>
            <Row
              label={t(lang, 'settings.workbench')}
              trailing={(
                <Switch
                  checked={config.workbench}
                  label={t(lang, 'settings.workbench')}
                  onChange={(workbench) => onUpdate({ workbench })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.execViz')}
              trailing={(
                <Switch
                  checked={config.execViz}
                  label={t(lang, 'settings.execViz')}
                  onChange={(execViz) => onUpdate({ execViz })}
                />
              )}
            />
            <Row
              label={t(lang, 'settings.memory')}
              trailing={(
                <Switch
                  checked={config.memory}
                  label={t(lang, 'settings.memory')}
                  onChange={(memory) => onUpdate({ memory })}
                />
              )}
            />
          </Section>

          <Section title={t(lang, 'settings.updates')}>
            <Row
              label={t(lang, 'settings.autoUpdate')}
              trailing={(
                <Switch
                  checked={config.autoUpdate}
                  label={t(lang, 'settings.autoUpdate')}
                  onChange={(autoUpdate) => onUpdate({ autoUpdate })}
                />
              )}
            />
            <Row
              label={updateStatusLabel}
              trailing={(
                <Button
                  size="sm"
                  variant={canInstall ? 'primary' : 'secondary'}
                  disabled={!bridge || busy}
                  onClick={canInstall ? handleApplyUpdate : handleCheckUpdate}
                >
                  {updateActionLabel}
                </Button>
              )}
            />
          </Section>
        </Stack>
      ) : null}

      {tab === 'config' ? (
        <Section title={t(lang, 'settings.tab.config')}>
          <Stack gap="sm">
            <TextArea
              value={jsonDraft}
              onInput={setJsonDraft}
              rows={7}
              mono
              placeholder={t(lang, 'settings.importPlaceholder')}
            />
            <InlineActions>
              <Button size="sm" variant="secondary" onClick={handleExport}>
                {t(lang, 'settings.export')}
              </Button>
              <Button size="sm" variant="primary" disabled={!jsonDraft.trim()} onClick={handleImport}>
                {t(lang, 'settings.import')}
              </Button>
              <Button size="sm" variant="danger" onClick={handleReset}>
                {t(lang, 'settings.reset')}
              </Button>
            </InlineActions>
          </Stack>
        </Section>
      ) : null}
    </Stack>
  );
}

export function SettingsInlineCard({
  config,
  lang,
  version,
  bridge,
  defaultExpanded = true,
  onUpdate,
  onNotify,
}: SettingsInlineCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const versionLabel = version.startsWith('v') ? version : `v${version}`;
  const summary = buildSummary(config, lang);

  return (
    <div>
      <button
        type="button"
        class="sl-ns-head"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--sl-s-2)', minWidth: 0 }}>
          <SlateMark />
          <span>{t(lang, 'settings.title')}</span>
          <Badge tone="neutral">{versionLabel}</Badge>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--sl-s-2)', marginLeft: 'auto', minWidth: 0 }}>
          <MetaText>{summary}</MetaText>
          <ChevronMark expanded={expanded} />
        </span>
      </button>
      {expanded ? (
        <div class="sl-ns-body">
          <SettingsContent config={config} lang={lang} bridge={bridge} onUpdate={onUpdate} onNotify={onNotify} />
        </div>
      ) : null}
    </div>
  );
}

export function SettingsModalView({
  config,
  lang,
  bridge,
  onUpdate,
  onNotify,
  onClose,
}: SettingsModalViewProps) {
  const resolvedLang = lang ?? resolveLanguage(config.language);

  return (
    <Dialog
      title={t(resolvedLang, 'settings.title')}
      subtitle={t(resolvedLang, 'settings.subtitle')}
      size="md"
      onClose={onClose}
    >
      <SettingsContent
        config={config}
        lang={resolvedLang}
        bridge={bridge}
        onUpdate={onUpdate}
        onNotify={onNotify}
      />
    </Dialog>
  );
}
