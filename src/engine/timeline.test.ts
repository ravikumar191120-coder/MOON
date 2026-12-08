import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAPTER_DEFINITIONS,
  evaluateTimeline,
  METEOR_SCHEDULE,
  MOON_FRACTURE,
  TIMELINE_MARKERS,
} from './timeline';
import { lemniscatePoint } from './math';

test('timeline transitions cleanly through all 6 phases (0..5)', () => {
  assert.equal(evaluateTimeline(-1).phaseName, 'locked');
  assert.equal(evaluateTimeline(0).phase, 1);
  assert.equal(evaluateTimeline(4.5).phaseName, 'constellations');
  assert.equal(evaluateTimeline(12).phase, 2);
  assert.equal(evaluateTimeline(12).phaseName, 'orbit');
  assert.equal(evaluateTimeline(22).phase, 3);
  assert.equal(evaluateTimeline(22).phaseName, 'storm');
  assert.equal(evaluateTimeline(30).phase, 4);
  assert.equal(evaluateTimeline(30).phaseName, 'kintsugi');
  assert.equal(evaluateTimeline(36).phase, 5);
  assert.equal(evaluateTimeline(36).phaseName, 'eternal');
  assert.equal(evaluateTimeline(41).sandboxActive, true);
  assert.equal(evaluateTimeline(39.5).sandboxActive, false);
});

test('Phase 2 binary Fibonacci spiral converges two moons to exact center at 16.5s', () => {
  const start = evaluateTimeline(9.0);
  const mid = evaluateTimeline(13.0);
  const almost = evaluateTimeline(16.48);
  const fused = evaluateTimeline(TIMELINE_MARKERS.FUSION_TIME);

  const distStart = Math.hypot(start.moon1.x - start.moon2.x, start.moon1.y - start.moon2.y);
  const distMid = Math.hypot(mid.moon1.x - mid.moon2.x, mid.moon1.y - mid.moon2.y);
  const distAlmost = Math.hypot(almost.moon1.x - almost.moon2.x, almost.moon1.y - almost.moon2.y);

  assert.ok(distStart > 0.5, 'Moons should start widely separated');
  assert.ok(distMid < distStart, 'Moons must spiral closer during Phase 2');
  assert.ok(distAlmost < 0.05, 'Moons must meet at center right before 16.5s');
  assert.equal(fused.fullMoonVisible, true);
  assert.ok(fused.fusionFlash > 0.8, 'Supernova fusion flash must peak at 16.5s');
});

test('Phase 3 shatters moon into 8 shards and Phase 4 reassembles every shard to zero offset', () => {
  assert.equal(MOON_FRACTURE.shards.length, 8);
  assert.equal(MOON_FRACTURE.seamPaths.length, 8);

  const intact = evaluateTimeline(22.0);
  assert.equal(intact.isShattered, false);
  for (const s of intact.shards) {
    assert.equal(s.offsetX, 0);
    assert.equal(s.offsetY, 0);
  }

  const shattered = evaluateTimeline(26.2);
  assert.equal(shattered.isShattered, true);
  for (const s of shattered.shards) {
    const displacement = Math.hypot(s.offsetX, s.offsetY);
    assert.ok(displacement > 0.5, `Shard ${s.id} should drift outward after shatter`);
  }

  const reviving = evaluateTimeline(28.0);
  assert.ok(reviving.goldenCoreIntensity > 0.7, 'Golden core must ignite in Phase 4');

  const healed = evaluateTimeline(33.2);
  assert.equal(healed.isShattered, false);
  assert.ok(healed.kintsugiGlow > 0.8, 'Kintsugi veins must glow after healing');
  for (const s of healed.shards) {
    assert.ok(Math.abs(s.offsetX) < 1e-6, `Shard ${s.id} X must snap home`);
    assert.ok(Math.abs(s.offsetY) < 1e-6, `Shard ${s.id} Y must snap home`);
    assert.ok(Math.abs(s.rotation) < 1e-6, `Shard ${s.id} rotation must snap home`);
  }
});

test('Phase 5 activates shield, infinity starfield, and schedules storm + shield meteor waves', () => {
  const stormMeteors = METEOR_SCHEDULE.filter((m) => m.wave === 'storm');
  const shieldMeteors = METEOR_SCHEDULE.filter((m) => m.wave === 'shield');
  assert.ok(stormMeteors.length >= 10 && stormMeteors.length <= 13);
  assert.ok(stormMeteors.some((m) => m.isComet && m.impactTime === TIMELINE_MARKERS.SHATTER_TIME));
  assert.ok(shieldMeteors.length >= 8);

  const p5 = evaluateTimeline(38.5);
  assert.ok(p5.shieldOpacity > 0.95);
  assert.ok(p5.infinityStarProgress > 0.9);
  assert.equal(p5.captionId, 'phase5_eternal');

  // Verify Infinity Symbol (Lemniscate) symmetry
  const pLeft = lemniscatePoint(Math.PI, 200, 100);
  const pRight = lemniscatePoint(0, 200, 100);
  assert.ok(Math.abs(pLeft.x + pRight.x) < 1e-6);
  assert.ok(Math.abs(pRight.x - 200) < 1e-6);
});

test('10/10 cinematic curves: act titles, whispers, camera zoom, letterbox, diamond-ring, and god-rays', () => {
  assert.equal(CHAPTER_DEFINITIONS.length, 5);
  assert.equal(evaluateTimeline(1.3).actTitle?.roman, 'ACT I');
  assert.equal(evaluateTimeline(10.0).actTitle?.title, 'Gravity');
  assert.equal(evaluateTimeline(28.0).actTitle?.title, 'Molten Gold');
  assert.equal(evaluateTimeline(34.2).actTitle?.title, 'Forever');

  // Micro-whispers appear at emotional beats
  const orbitWhisper = evaluateTimeline(13.5);
  assert.equal(orbitWhisper.microWhisper, 'Two orbits. One gravity.');
  assert.ok(orbitWhisper.microWhisperOpacity > 0.8);

  const shatterWhisper = evaluateTimeline(25.4);
  assert.equal(shatterWhisper.microWhisper, 'Still beating in the dark.');
  assert.ok(shatterWhisper.microWhisperOpacity > 0.8);

  // Camera dolly-in before fusion & pullback after shatter
  const preFusion = evaluateTimeline(16.4);
  const postShatter = evaluateTimeline(25.5);
  assert.ok(preFusion.cameraZoom > 1.1, 'Camera should dolly in toward fusion');
  assert.ok(postShatter.cameraZoom < 0.98, 'Camera should pull back during shatter drift');

  // Diamond ring flash peaks right at fusion contact
  assert.ok(evaluateTimeline(16.48).diamondRingFlash > 0.8);
  assert.equal(evaluateTimeline(5.0).diamondRingFlash, 0);

  // God-rays glow during fusion and eternal Kintsugi phase
  assert.ok(evaluateTimeline(17.5).godRayIntensity > 0.7);
  assert.ok(evaluateTimeline(35.0).godRayIntensity > 0.7);

  // Letterbox bars engage during film and retract for sandbox finale
  assert.equal(evaluateTimeline(-1).letterboxProgress, 0);
  assert.ok(evaluateTimeline(15.0).letterboxProgress > 0.99);
  assert.equal(evaluateTimeline(40.5).letterboxProgress, 0);
});
