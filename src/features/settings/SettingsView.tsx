import type { ChatFont, DensityScale, MascotSpecies, SlateConfig } from '../../shared/config';
import { Button, Card, Dialog, Row, Section, Segmented, Stack, Switch } from '../../ui/kit';
import type { SegmentedOption } from '../../ui/kit';

export interface SettingsModalViewProps {
  config: SlateConfig;
  onUpdate: (patch: Partial<SlateConfig>) => void;
  onClose: () => void;
}

const DENSITY_OPTIONS: ReadonlyArray<SegmentedOption<DensityScale>> = [
  { value: 'compact', label: 'Compact' },
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'spacious', label: 'Spacious' },
];

const CHAT_FONT_OPTIONS: ReadonlyArray<SegmentedOption<ChatFont>> = [
  { value: 'serif', label: 'Lora' },
  { value: 'sans', label: 'Default' },
];

const MASCOT_CHIPS: ReadonlyArray<{ id: MascotSpecies; label: string }> = [
  { id: 'c', label: 'Clawd' },
  { id: 'k', label: 'Cat' },
  { id: 'w', label: 'Whale' },
];

function toggleMascot(current: ReadonlyArray<MascotSpecies>, id: MascotSpecies): MascotSpecies[] {
  const active = new Set<MascotSpecies>(current);
  if (active.has(id)) {
    active.delete(id);
  } else {
    active.add(id);
  }
  return MASCOT_CHIPS.map((chip) => chip.id).filter((species) => active.has(species));
}

export function SettingsModalView({ config, onUpdate, onClose }: SettingsModalViewProps) {
  return (
    <Dialog
      title="Slate v2"
      subtitle="Native Antigravity theme · Unified 4px scale"
      size="md"
      onClose={onClose}
    >
      <Stack>
        <Card>
          <Row
            label="Theme & Colors"
            description="Colors follow Antigravity Settings → Appearance → Preset"
          />
        </Card>

        <Section title="Layout & Typography">
          <Row
            label="Density & Chat Spacing"
            trailing={(
              <Segmented
                value={config.density}
                options={DENSITY_OPTIONS}
                onChange={(density) => onUpdate({ density })}
              />
            )}
          />
          <Row
            label="Chat Prose Font"
            trailing={(
              <Segmented
                value={config.chatFont}
                options={CHAT_FONT_OPTIONS}
                onChange={(chatFont) => onUpdate({ chatFont })}
              />
            )}
          />
          <Row
            label="Clean Markdown Tables"
            trailing={(
              <Switch
                checked={config.cleanTables}
                label="Clean Markdown Tables"
                onChange={(cleanTables) => onUpdate({ cleanTables })}
              />
            )}
          />
        </Section>

        <Section title="Chrome & 300Hz Performance">
          <Row
            label="Sidebar Status Alignment"
            trailing={(
              <Switch
                checked={config.sidebarPolish}
                label="Sidebar Status Alignment"
                onChange={(sidebarPolish) => onUpdate({ sidebarPolish })}
              />
            )}
          />
          <Row
            label="Flat Overview Layout"
            trailing={(
              <Switch
                checked={config.flatOverview}
                label="Flat Overview Layout"
                onChange={(flatOverview) => onUpdate({ flatOverview })}
              />
            )}
          />
          <Row
            label="Suppress Focus Rings"
            trailing={(
              <Switch
                checked={config.suppressFocusRing}
                label="Suppress Focus Rings"
                onChange={(suppressFocusRing) => onUpdate({ suppressFocusRing })}
              />
            )}
          />
          <Row
            label="300Hz Perf Guard"
            description="Purges host :has() sheets & isolates turns"
            trailing={(
              <Switch
                checked={config.perfGuard}
                label="300Hz Perf Guard"
                onChange={(perfGuard) => onUpdate({ perfGuard })}
              />
            )}
          />
          <Row
            label="Auto-Unfold Worked For"
            trailing={(
              <Switch
                checked={config.autoUnfoldWorkedFor}
                label="Auto-Unfold Worked For"
                onChange={(autoUnfoldWorkedFor) => onUpdate({ autoUnfoldWorkedFor })}
              />
            )}
          />
        </Section>

        <Section title="Modules">
          <Row
            label="Pulse Context & Quotas"
            trailing={(
              <Switch
                checked={config.pulse}
                label="Pulse Context & Quotas"
                onChange={(pulse) => onUpdate({ pulse })}
              />
            )}
          />
          <Row
            label="Memory Modal"
            trailing={(
              <Switch
                checked={config.memory}
                label="Memory Modal"
                onChange={(memory) => onUpdate({ memory })}
              />
            )}
          />
          <Row
            label="Mascots"
            trailing={(
              <>
                {MASCOT_CHIPS.map((chip) => {
                  const active = config.mascots.includes(chip.id);
                  return (
                    <Button
                      key={chip.id}
                      size="sm"
                      variant={active ? 'primary' : 'secondary'}
                      pressed={active}
                      onClick={() => onUpdate({ mascots: toggleMascot(config.mascots, chip.id) })}
                    >
                      {chip.label}
                    </Button>
                  );
                })}
              </>
            )}
          />
        </Section>
      </Stack>
    </Dialog>
  );
}
