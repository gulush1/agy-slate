import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadTs } from './_load-ts.mjs';

const { createUsageRollupReader, classifyModelBrand, normalizeModelName } = await loadTs(
  'src/daemon/usage-rollup.ts',
);

const DAY_MS = 86_400_000;

function withTempBrain(fn) {
  return async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'slate-v2-rollup-'));
    try {
      await fn(root);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };
}

function writeTranscript(brainRoot, convId, lines, mtimeMs) {
  const logsDir = path.join(brainRoot, convId, '.system_generated', 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const filePath = path.join(logsDir, 'transcript.jsonl');
  const body = `${lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n')}\n`;
  fs.writeFileSync(filePath, body, 'utf8');
  if (typeof mtimeMs === 'number') {
    const dt = new Date(mtimeMs);
    fs.utimesSync(filePath, dt, dt);
  }
  return filePath;
}

function isoDaysAgo(daysAgo, hourLocal = 14) {
  const d = new Date();
  d.setHours(hourLocal, 15, 0, 0);
  d.setTime(d.getTime() - daysAgo * DAY_MS);
  return d.toISOString();
}

describe('usage-rollup accuracy & scale', () => {
  it(
    'scans >300 conversation dirs without truncation and preserves long multi-week streaks buried below newer subagent dirs',
    withTempBrain(async (brainRoot) => {
      const now = Date.now();
      // Create 340 recent subagent dirs on day 0 (previously blew past MAX_CONVERSATION_DIRS = 300)
      const todayIso = isoDaysAgo(0, 15);
      for (let i = 0; i < 340; i += 1) {
        writeTranscript(
          brainRoot,
          `subagent-${String(i).padStart(4, '0')}`,
          [
            {
              step_index: 0,
              source: 'SYSTEM',
              type: 'SYSTEM_MESSAGE',
              created_at: todayIso,
              content: 'Worker brief',
            },
            {
              step_index: 1,
              source: 'MODEL',
              type: 'PLANNER_RESPONSE',
              created_at: todayIso,
              model: 'gemini-4-carbon-high',
              input_tokens: 100,
              cache_read_tokens: 50_000,
              output_tokens: 25,
              thinking: 'working',
              tool_calls: [{ name: 'read_file', args: { Path: '"a.ts"' } }],
            },
          ],
          now - i * 10,
        );
      }

      // Create 43 real user conversations across 43 consecutive days (days 0..42) with older mtimes
      for (let day = 0; day < 43; day += 1) {
        const ts = isoDaysAgo(day, 11);
        writeTranscript(
          brainRoot,
          `user-day-${String(day).padStart(2, '0')}`,
          [
            {
              step_index: 0,
              source: 'USER_EXPLICIT',
              type: 'USER_INPUT',
              created_at: ts,
              content: `Question on day ${day}`,
            },
            {
              step_index: 1,
              source: 'MODEL',
              type: 'PLANNER_RESPONSE',
              created_at: ts,
              model: 'gemini-4-neon-xhigh',
              input_tokens: 1000,
              cache_read_tokens: 90_000,
              output_tokens: 200,
              content: `Final reply on day ${day}`,
            },
          ],
          now - (day + 1) * DAY_MS,
        );
      }

      const reader = createUsageRollupReader(brainRoot);
      const rollup = await reader.read({ rangeDays: 0 });

      // Only the 43 real user transcripts count as user sessions (NOT 300 and NOT 383!)
      assert.equal(rollup.sessions, 43);
      // 43 user prompts + 43 final replies = 86 conversational messages
      assert.equal(rollup.messages, 86);
      // Full 43-day streak preserved without 300-dir truncation
      assert.equal(rollup.activeDays, 43);
      assert.equal(rollup.currentStreak, 43);
      assert.equal(rollup.longestStreak, 43);
      // Fresh tokens only: 340 * (100+25) + 43 * (1000+200) = 42_500 + 51_600 = 94_100 (zero cache_read_tokens inflation)
      assert.equal(rollup.totalTokens, 94_100);
    }),
  );

  it(
    'includes subagent tokens, models, and activeDays while excluding subagents from sessions and messages',
    withTempBrain(async (brainRoot) => {
      const day0 = isoDaysAgo(0, 16);
      const day1 = isoDaysAgo(1, 9);

      // 1 real user session on day 0 using Claude Opus
      writeTranscript(brainRoot, 'user-conv-1', [
        {
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          created_at: day0,
          content: 'Run a swarm audit',
        },
        {
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: day0,
          model: 'claude-opus-5-5-high',
          input_tokens: 2000,
          cache_read_tokens: 80_000,
          output_tokens: 500,
          content: 'Audit complete.',
        },
      ]);

      // 2 background subagent/swarm runs on day 1 (no USER_INPUT, even with final PLANNER_RESPONSE content)
      for (let i = 0; i < 2; i += 1) {
        writeTranscript(brainRoot, `swarm-worker-${i}`, [
          {
            step_index: 0,
            source: 'SYSTEM',
            type: 'SYSTEM_MESSAGE',
            created_at: day1,
            content: 'Subagent assignment',
          },
          {
            step_index: 1,
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            created_at: day1,
            model: 'gemini-4-carbon-high',
            input_tokens: 4000,
            cache_read_tokens: 120_000,
            output_tokens: 1000,
            tool_calls: [{ name: 'edit_file', args: { Path: '"x.ts"' } }],
          },
          {
            step_index: 2,
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            created_at: day1,
            model: 'gemini-4-carbon-high',
            input_tokens: 3000,
            cache_read_tokens: 125_000,
            output_tokens: 500,
            content: 'Posted [done] to board.',
          },
        ]);
      }

      const reader = createUsageRollupReader(brainRoot);
      const rollup = await reader.read();

      assert.equal(rollup.sessions, 1);
      assert.equal(rollup.messages, 2);
      assert.equal(rollup.activeDays, 2);
      assert.equal(rollup.currentStreak, 2);
      // 2500 (user session) + 2 * (5000 + 3500) (subagents) = 19_500
      assert.equal(rollup.totalTokens, 19_500);
      assert.equal(rollup.favoriteModel, 'Carbon');
      assert.equal(rollup.models.length, 2);
      assert.equal(rollup.models[0].name, 'Carbon');
      assert.equal(rollup.models[0].brand, 'gemini');
      assert.equal(rollup.models[0].tokens, 17_000);
      assert.equal(rollup.models[0].sessions, 0);
      assert.equal(rollup.models[1].name, 'Opus 5.5');
      assert.equal(rollup.models[1].brand, 'claude');
      assert.equal(rollup.models[1].tokens, 2500);
      assert.equal(rollup.models[1].sessions, 1);
      // Peak hour reflects the 4 subagent API turns at 09:00 over 2 turns at 16:00
      assert.equal(rollup.peakHour, 9);
    }),
  );

  it(
    'excludes cache_read_tokens from token totals while keeping cache_read_tokens as a fallback activity signal',
    withTempBrain(async (brainRoot) => {
      const ts = isoDaysAgo(0, 13);
      writeTranscript(brainRoot, 'cache-only-conv', [
        {
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          created_at: ts,
          content: 'Quick check',
        },
        {
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: ts,
          model: 'gemini-4-hydrogen-xhigh',
          input_tokens: 400,
          output_tokens: 100,
          cache_read_tokens: 9_999_999,
          content: 'Answered without 10M cache inflation.',
        },
      ]);

      // Day 1 has only a cache_read_tokens telemetry line (0 fresh input/output tokens)
      const yesterday = isoDaysAgo(1, 10);
      writeTranscript(brainRoot, 'cache-fallback-day', [
        {
          created_at: yesterday,
          model: 'gemini-4-hydrogen-high',
          cache_read_tokens: 42_000,
        },
      ]);

      const reader = createUsageRollupReader(brainRoot);
      const rollup = await reader.read();

      assert.equal(rollup.totalTokens, 500);
      assert.equal(rollup.activeDays, 2);
      assert.equal(rollup.models.length, 1);
      assert.equal(rollup.models[0].name, 'Hydrogen');
      assert.equal(rollup.models[0].tokens, 500);
    }),
  );

  it(
    'ignores intermediate PLANNER_RESPONSE tool-call loops (including long >16KB lines) and counts only USER_INPUT + final visible replies',
    withTempBrain(async (brainRoot) => {
      const ts = isoDaysAgo(0, 18);
      const hugeThinking = 'Reasoning step about architecture. '.repeat(600); // ~21 KB thinking prefix
      const hugeToolPayload = 'x'.repeat(12_000); // >10 KB inside tool_calls args

      writeTranscript(brainRoot, 'tool-loop-chat', [
        {
          step_index: 0,
          source: 'SYSTEM',
          type: 'SYSTEM_MESSAGE',
          created_at: ts,
          content: 'System instructions',
        },
        {
          step_index: 1,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          created_at: ts,
          content: 'Refactor the module',
        },
        // Silent tool call (no content)
        {
          step_index: 2,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: ts,
          model: 'gemini-4-carbon-high',
          input_tokens: 500,
          output_tokens: 100,
          thinking: 'Let me read the file.',
          tool_calls: [{ name: 'read_file', args: { Path: '"src/index.ts"' } }],
        },
        // GENERIC tool output containing escaped JSON fields (must never count as tokens, models, or messages)
        {
          step_index: 3,
          source: 'MODEL',
          type: 'GENERIC',
          created_at: ts,
          content: 'File output with "input_tokens": 999999 and "model": "\\"',
        },
        // Long (>33 KB) intermediate tool-call turn that ALSO has preamble content + tool_calls
        {
          step_index: 4,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: ts,
          model: 'gemini-4-carbon-high',
          input_tokens: 700,
          output_tokens: 300,
          thinking: hugeThinking,
          content: 'I will now write the refactored file.',
          tool_calls: [
            {
              name: 'write_file',
              args: { Path: '"src/index.ts"', Content: hugeToolPayload, model: '"gemini-4-neon-xhigh"' },
            },
          ],
        },
        // Aborted/empty PLANNER_RESPONSE with empty/whitespace content and no tool_calls (must NOT count)
        {
          step_index: 5,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: ts,
          model: 'gemini-4-carbon-high',
          input_tokens: 100,
          output_tokens: 0,
          content: '   \n\t  ',
        },
        // Final visible assistant reply after long thinking (>21 KB) with NO tool_calls (MUST count!)
        {
          step_index: 6,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: ts,
          model: 'gemini-4-carbon-high',
          input_tokens: 800,
          output_tokens: 200,
          thinking: hugeThinking,
          content: 'Refactoring is complete and all checks pass.',
        },
      ]);

      const reader = createUsageRollupReader(brainRoot);
      const rollup = await reader.read();

      assert.equal(rollup.sessions, 1);
      // Exactly 1 USER_INPUT + 1 final PLANNER_RESPONSE = 2 messages (steps 0, 2, 3, 4, 5 excluded!)
      assert.equal(rollup.messages, 2);
      // 600 + 1000 + 100 + 1000 = 2700 tokens (step 3 GENERIC excluded)
      assert.equal(rollup.totalTokens, 2700);
      // Escaped args.model in step 4 and "\\" in step 3 did NOT pollute models
      assert.equal(rollup.models.length, 1);
      assert.equal(rollup.models[0].name, 'Carbon');
    }),
  );

  it('normalizes model names cleanly and classifies brands accurately', () => {
    assert.equal(normalizeModelName('gemini-4-carbon-high'), 'Carbon');
    assert.equal(normalizeModelName('Gemini 4 Neon Extra High'), 'Neon');
    assert.equal(normalizeModelName('gemini-4-hydrogen-tiered-high'), 'Hydrogen');
    assert.equal(normalizeModelName('gemini-helium-xhigh'), 'Helium');
    assert.equal(normalizeModelName('gemini-3.8-flash-high'), 'Flash 3.8');
    assert.equal(normalizeModelName('gemini-2.5-flash-lite'), 'Flash Lite 2.5');
    assert.equal(normalizeModelName('gemini-2.5-pro'), 'Gemini 2.5 Pro');
    assert.equal(normalizeModelName('claude-opus-5-5-high'), 'Opus 5.5');
    assert.equal(normalizeModelName('claude-sonnet-5-5-low'), 'Sonnet 5.5');
    assert.equal(normalizeModelName('claude-3-5-haiku-20241022'), 'Haiku 3.5');
    assert.equal(normalizeModelName('Orchestrator (Carbon)'), 'Orchestrator');
    assert.equal(normalizeModelName('gpt-5.4-high'), 'GPT-5.4');
    assert.equal(normalizeModelName('gpt-5-codex'), 'GPT-5 Codex');
    assert.equal(normalizeModelName('o3-high'), 'o3');
    assert.equal(normalizeModelName('\\'), '');

    assert.equal(classifyModelBrand('Carbon'), 'gemini');
    assert.equal(classifyModelBrand('Flash 3.8'), 'gemini');
    assert.equal(classifyModelBrand('Opus 5.5'), 'claude');
    assert.equal(classifyModelBrand('Sonnet 5.5'), 'claude');
    assert.equal(classifyModelBrand('GPT-5.4'), 'openai');
    assert.equal(classifyModelBrand('Orchestrator'), 'antigravity');
  });

  it(
    'filters KPIs by rangeDays and invalidates per-transcript cache immediately when a transcript grows',
    withTempBrain(async (brainRoot) => {
      const today = isoDaysAgo(0, 12);
      const twentyDaysAgo = isoDaysAgo(20, 12);

      const recentPath = writeTranscript(brainRoot, 'recent-chat', [
        { source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: today, content: 'Hello' },
        {
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: today,
          model: 'gemini-4-carbon-high',
          input_tokens: 300,
          output_tokens: 100,
          content: 'Hi there!',
        },
      ]);

      writeTranscript(brainRoot, 'older-chat', [
        { source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: twentyDaysAgo, content: 'Old question' },
        {
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: twentyDaysAgo,
          model: 'gemini-4-neon-xhigh',
          input_tokens: 1000,
          output_tokens: 500,
          content: 'Old answer',
        },
      ]);

      const reader = createUsageRollupReader(brainRoot);
      const all = await reader.read({ rangeDays: 0 });
      const week = await reader.read({ rangeDays: 7 });

      assert.equal(all.sessions, 2);
      assert.equal(all.messages, 4);
      assert.equal(all.totalTokens, 1900);

      assert.equal(week.sessions, 1);
      assert.equal(week.messages, 2);
      assert.equal(week.totalTokens, 400);

      // Append a new turn to recent-chat without touching brainRoot directory mtime
      const extraLines = [
        JSON.stringify({ source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: today, content: 'Follow-up' }),
        JSON.stringify({
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: today,
          model: 'gemini-4-carbon-high',
          input_tokens: 200,
          output_tokens: 50,
          content: 'Follow-up reply',
        }),
      ].join('\n');
      fs.appendFileSync(recentPath, `${extraLines}\n`, 'utf8');

      const refreshed = await reader.read({ rangeDays: 7 });
      assert.equal(refreshed.sessions, 1);
      assert.equal(refreshed.messages, 4);
      assert.equal(refreshed.totalTokens, 650);
    }),
  );

  it(
    'persists perDirCache and rollups to cachePath for instant cold start and skips re-parsing unchanged transcripts',
    withTempBrain(async (brainRoot) => {
      const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slate-v2-rollup-cache-'));
      try {
        const cachePath = path.join(cacheDir, 'usage-cache.json');
        const today = isoDaysAgo(0, 12);
        const twentyDaysAgo = isoDaysAgo(20, 12);

        writeTranscript(brainRoot, 'chat-old', [
          { source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: twentyDaysAgo, content: 'Old question' },
          {
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            created_at: twentyDaysAgo,
            model: 'gemini-4-neon-xhigh',
            input_tokens: 1000,
            output_tokens: 500,
            content: 'Old answer',
          },
        ]);

        const recentPath = writeTranscript(brainRoot, 'chat-recent', [
          { source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: today, content: 'Hello' },
          {
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            created_at: today,
            model: 'gemini-4-carbon-high',
            input_tokens: 300,
            output_tokens: 100,
            content: 'Hi there!',
          },
        ]);

        const reader1 = createUsageRollupReader(brainRoot, { cachePath });
        const initial = await reader1.read({ rangeDays: 0 });
        assert.equal(initial.sessions, 2);
        assert.equal(initial.messages, 4);
        assert.equal(initial.totalTokens, 1900);

        const deadline = Date.now() + 500;
        while (!fs.existsSync(cachePath) && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 10));
        }
        assert.equal(fs.existsSync(cachePath), true);

        const persisted = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
        assert.equal(persisted.v, 1);
        assert.equal(Object.hasOwn(persisted.dirs, 'chat-old'), true);
        assert.equal(Object.hasOwn(persisted.dirs, 'chat-recent'), true);
        assert.equal(persisted.rollups['0']?.messages, 4);

        const extraLines = [
          JSON.stringify({ source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: today, content: 'Follow-up' }),
          JSON.stringify({
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            created_at: today,
            model: 'gemini-4-carbon-high',
            input_tokens: 200,
            output_tokens: 50,
            content: 'Follow-up reply',
          }),
        ].join('\n');
        fs.appendFileSync(recentPath, `${extraLines}\n`, 'utf8');

        const reader2 = createUsageRollupReader(brainRoot, { cachePath });
        const cold = await reader2.read({ rangeDays: 0 });
        assert.equal(cold.sessions, 2);
        assert.equal(cold.messages, 4);
        assert.equal(cold.totalTokens, 1900);

        const refreshed = await reader2.read({ rangeDays: 0 });
        assert.equal(refreshed.sessions, 2);
        assert.equal(refreshed.messages, 6);
        assert.equal(refreshed.totalTokens, 2150);

        const refreshDeadline = Date.now() + 500;
        let updated = null;
        while (Date.now() < refreshDeadline) {
          try {
            updated = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
            if (updated.rollups['0']?.messages === 6) break;
          } catch {
            void 0;
          }
          await new Promise((r) => setTimeout(r, 10));
        }
        assert.equal(updated?.rollups?.['0']?.messages, 6);
      } finally {
        fs.rmSync(cacheDir, { recursive: true, force: true, maxRetries: 5 });
      }
    }),
  );

  it(
    'ignores corrupt cachePath JSON safely and falls back to live scan',
    withTempBrain(async (brainRoot) => {
      const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slate-v2-rollup-cache-'));
      try {
        const cachePath = path.join(cacheDir, 'usage-cache.json');
        fs.writeFileSync(cachePath, '{corrupt', 'utf8');

        const today = isoDaysAgo(0, 12);
        writeTranscript(brainRoot, 'chat-live', [
          { source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: today, content: 'Hello' },
          {
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            created_at: today,
            model: 'gemini-4-carbon-high',
            input_tokens: 300,
            output_tokens: 100,
            content: 'Hi there!',
          },
        ]);

        const reader = createUsageRollupReader(brainRoot, { cachePath });
        const rollup = await reader.read({ rangeDays: 0 });
        assert.equal(rollup.sessions, 1);
        assert.equal(rollup.messages, 2);
        assert.equal(rollup.totalTokens, 400);
      } finally {
        fs.rmSync(cacheDir, { recursive: true, force: true, maxRetries: 5 });
      }
    }),
  );

  it(
    'warmup() primes live scan without blocking UI cold-start snapshot and invalidates stale other-range diskRollups on dirty sync',
    withTempBrain(async (brainRoot) => {
      const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slate-v2-rollup-cache-'));
      try {
        const cachePath = path.join(cacheDir, 'usage-cache.json');
        const today = isoDaysAgo(0, 12);
        const twentyDaysAgo = isoDaysAgo(20, 12);

        writeTranscript(brainRoot, 'chat-old', [
          { source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: twentyDaysAgo, content: 'Old question' },
          {
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            created_at: twentyDaysAgo,
            model: 'gemini-4-neon-xhigh',
            input_tokens: 1000,
            output_tokens: 500,
            content: 'Old answer',
          },
        ]);

        const recentPath = writeTranscript(brainRoot, 'chat-recent', [
          { source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: today, content: 'Hello' },
          {
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            created_at: today,
            model: 'gemini-4-carbon-high',
            input_tokens: 300,
            output_tokens: 100,
            content: 'Hi there!',
          },
        ]);

        const reader1 = createUsageRollupReader(brainRoot, { cachePath });
        const all1 = await reader1.read({ rangeDays: 0 });
        const week1 = await reader1.read({ rangeDays: 7 });
        assert.equal(all1.messages, 4);
        assert.equal(week1.messages, 2);

        const seedDeadline = Date.now() + 500;
        let seeded = null;
        while (Date.now() < seedDeadline) {
          try {
            seeded = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
            if (seeded.rollups?.['0']?.messages === 4 && seeded.rollups?.['7']?.messages === 2) break;
          } catch {
            void 0;
          }
          await new Promise((r) => setTimeout(r, 10));
        }
        assert.equal(seeded?.rollups?.['0']?.messages, 4);
        assert.equal(seeded?.rollups?.['7']?.messages, 2);

        const extraLines = [
          JSON.stringify({ source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: today, content: 'Follow-up' }),
          JSON.stringify({
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            created_at: today,
            model: 'gemini-4-carbon-high',
            input_tokens: 200,
            output_tokens: 50,
            content: 'Follow-up reply',
          }),
        ].join('\n');
        fs.appendFileSync(recentPath, `${extraLines}\n`, 'utf8');

        const reader2 = createUsageRollupReader(brainRoot, { cachePath });
        const warmP = reader2.warmup({ rangeDays: 0 });
        const cold = await reader2.read({ rangeDays: 0 });
        assert.equal(cold.messages, 4);

        const warmed = await warmP;
        assert.equal(warmed.messages, 6);

        const week = await reader2.read({ rangeDays: 7 });
        assert.equal(week.messages, 4);
        assert.equal(week.totalTokens, 650);

        const weekDeadline = Date.now() + 500;
        let updated = null;
        while (Date.now() < weekDeadline) {
          try {
            updated = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
            if (updated.rollups?.['7']?.messages === 4) break;
          } catch {
            void 0;
          }
          await new Promise((r) => setTimeout(r, 10));
        }
        assert.equal(updated?.rollups?.['7']?.messages, 4);
      } finally {
        fs.rmSync(cacheDir, { recursive: true, force: true, maxRetries: 5 });
      }
    }),
  );
});
