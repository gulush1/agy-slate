import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const mascotRig = require('../dual-mascot-rig.js');

test('dual-mascot-rig.js strictly defines 3 species (clawd, cat, whale) with zero removed dragon/mini/habitat artifacts', () => {
  assert.deepEqual(mascotRig.MASCOT_SPECIES_ORDER, ['c', 'k', 'w']);
  assert.equal(mascotRig.MASCOT_MAX_PER_SPECIES, 1);
  assert.equal(mascotRig.MASCOT_MAX_TOTAL, 3);

  assert.ok(mascotRig.CLAWD_PARTS && mascotRig.CLAWD_PARTS.body && mascotRig.CLAWD_PARTS.eyes);
  assert.ok(mascotRig.CAT_PARTS && mascotRig.CAT_PARTS.body && mascotRig.CAT_PARTS.eyes);
  assert.ok(mascotRig.WHALE_PARTS && mascotRig.WHALE_PARTS.body && mascotRig.WHALE_PARTS.eyes);
  assert.equal(mascotRig.DRAGON_PARTS, undefined);

  for (const kind of ['clawd', 'cat', 'whale']) {
    const layers = mascotRig.buildClipLayers(kind, 'idle', 0);
    assert.ok(Array.isArray(layers) && layers.length > 0, `Expected clip layers for ${kind}`);
  }

  const rigSrc = fs.readFileSync(path.join(ROOT_DIR, 'dual-mascot-rig.js'), 'utf8');
  assert.equal(/DRAGON_PARTS|miniCrabs|habitatProp/.test(rigSrc), false);
});

test('parseMascotRoster, parseMascotSpec, encodeMascotSpec, normalizeMascotValue, and isValidMascotValue handle live & legacy inputs', () => {
  assert.deepEqual(mascotRig.parseMascotRoster('r:c1,k1,w1'), { c: 1, k: 1, w: 1 });
  assert.deepEqual(mascotRig.parseMascotSpec('crab'), { c: 1, k: 1, w: 0 });
  assert.deepEqual(mascotRig.parseMascotSpec('dual'), { c: 1, k: 1, w: 0 });
  assert.deepEqual(mascotRig.parseMascotSpec('cat'), { c: 0, k: 1, w: 0 });
  assert.deepEqual(mascotRig.parseMascotSpec('whale'), { c: 0, k: 0, w: 1 });
  assert.deepEqual(mascotRig.parseMascotSpec('off'), { c: 0, k: 0, w: 0 });
  assert.deepEqual(mascotRig.parseMascotSpec(false), { c: 0, k: 0, w: 0 });

  assert.equal(mascotRig.encodeMascotSpec({ c: 1, k: 1, w: 1 }), 'r:c1,k1,w1');
  assert.equal(mascotRig.encodeMascotSpec({ c: 1, k: 0, w: 0 }), 'r:c1');
  assert.equal(mascotRig.encodeMascotSpec({ c: 0, k: 0, w: 0 }), 'off');

  // Legacy values are safely ignored/normalized without throwing
  assert.deepEqual(mascotRig.parseMascotRoster('r:c1,d1+m'), { c: 1, k: 0, w: 0 });
  assert.equal(mascotRig.normalizeMascotValue('r:c1,d1+m'), 'r:c1');
  assert.deepEqual(mascotRig.parseMascotRoster('quad'), { c: 1, k: 1, w: 1 });
  assert.equal(mascotRig.normalizeMascotValue('quad'), 'r:c1,k1,w1');

  assert.equal(mascotRig.parseMascotRoster('r:invalid'), null);
  assert.equal(mascotRig.normalizeMascotValue('r:invalid', 'off'), 'off');

  assert.equal(mascotRig.isValidMascotValue('r:c1,k1,w1'), true);
  assert.equal(mascotRig.isValidMascotValue('crab'), true);
  assert.equal(mascotRig.isValidMascotValue('off'), true);
  assert.equal(mascotRig.isValidMascotValue('r:invalid'), false);
  assert.equal(mascotRig.isValidMascotValue(false), false);
});

test('physics and layout helpers behave deterministically', () => {
  // resolveGroundSeparation keeps bodies inside stage bounds and separated by >= minGap
  const bodies = [
    { cx: 4, halfW: 20, locked: false },
    { cx: 18, halfW: 20, locked: false },
    { cx: 706, halfW: 20, locked: false },
  ];
  mascotRig.resolveGroundSeparation(bodies, 12, 708, 6);
  assert.ok(bodies[0].cx >= 12 + 20);
  assert.ok(bodies[2].cx <= 708 - 20);
  assert.ok(bodies[1].cx - bodies[0].cx >= 20 + 20 + 6 - 0.02);

  // Locked body stays pinned while unlocked neighbor resolves overlap
  const lockedPair = [
    { cx: 200, halfW: 20, locked: true },
    { cx: 210, halfW: 20, locked: false },
  ];
  mascotRig.resolveGroundSeparation(lockedPair, 12, 708, 6);
  assert.equal(lockedPair[0].cx, 200);
  assert.ok(lockedPair[1].cx >= 246 - 0.02);

  // classifyPairEncounter
  assert.deepEqual(
    mascotRig.classifyPairEncounter({
      xA: 100,
      yA: 0,
      walkingA: true,
      dirA: 1,
      xB: 130,
      yB: 0,
      walkingB: true,
      dirB: -1,
    }),
    { kind: 'bump', sign: 1 }
  );
  assert.deepEqual(
    mascotRig.classifyPairEncounter({
      xA: 100,
      yA: 0,
      walkingA: true,
      dirA: 1,
      xB: 125,
      yB: 0,
      walkingB: false,
      dirB: -1,
    }),
    { kind: 'passBy', mover: 'A', stationary: 'B', dir: 1 }
  );
  assert.equal(
    mascotRig.classifyPairEncounter({
      xA: 100,
      yA: 0,
      walkingA: true,
      dirA: 1,
      xB: 250,
      yB: 0,
      walkingB: true,
      dirB: -1,
    }),
    null
  );
  assert.equal(
    mascotRig.classifyPairEncounter({
      xA: 100,
      yA: 0,
      walkingA: false,
      dirA: 1,
      xB: 120,
      yB: 0,
      walkingB: false,
      dirB: -1,
    }),
    null
  );

  // chooseObstacleAction
  assert.equal(mascotRig.chooseObstacleAction({ canLeap: true, canPerch: true, roll: 0.1 }), 'leapfrog');
  assert.equal(mascotRig.chooseObstacleAction({ canLeap: true, canPerch: true, roll: 0.5 }), 'autoPerch');
  assert.equal(mascotRig.chooseObstacleAction({ canLeap: true, canPerch: true, roll: 0.9 }), 'greetTurn');
  assert.equal(mascotRig.chooseObstacleAction({ canLeap: false, canPerch: false, roll: 0.1 }), 'greetTurn');
});
