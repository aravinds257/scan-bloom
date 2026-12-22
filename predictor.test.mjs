import assert from 'node:assert/strict';
import {
  calculateDueDate,
  calculateNubAngle,
  estimateGender,
} from './predictor.js';
import { analyzeScanImageData } from './scanAnalyzer.js';

// Minimal Temporal.PlainDate polyfill check for Node if not natively enabled
if (typeof Temporal === 'undefined') {
  const { Temporal: TemporalPoly } = await import('temporal-polyfill').catch(() => ({}));
  if (TemporalPoly) globalThis.Temporal = TemporalPoly;
}

if (typeof Temporal !== 'undefined') {
  const today = Temporal.PlainDate.from('2026-12-19');

  // 1. LMP method (28-day cycle)
  const lmpRes = calculateDueDate({
    method: 'lmp',
    lmpDate: '2026-09-26',
    cycleLength: 28,
    today,
  });
  assert.equal(lmpRes.edd.toString(), '2027-07-03');
  assert.equal(lmpRes.gaWeeks, 12);
  assert.equal(lmpRes.gaRemDays, 0);
  assert.equal(lmpRes.trimester, '1st Trimester');

  // 2. LMP method with 32-day cycle (+4 days)
  const lmpLong = calculateDueDate({
    method: 'lmp',
    lmpDate: '2026-09-26',
    cycleLength: 32,
    today,
  });
  assert.equal(lmpLong.edd.toString(), '2027-07-07');

  // 3. Ultrasound scan date method (12w 3d on 2026-12-19 -> 280 - 87 = 193 days remaining)
  const scanRes = calculateDueDate({
    method: 'scan',
    ultrasoundDate: '2026-12-19',
    scanWeeks: 12,
    scanDays: 3,
    today,
  });
  assert.equal(scanRes.daysRemaining, 193);
  assert.equal(scanRes.gaWeeks, 12);
  assert.equal(scanRes.gaRemDays, 3);

  // 4. IVF 5-day transfer (+261 days)
  const ivfRes = calculateDueDate({
    method: 'conception',
    conceptionDate: '2026-10-01',
    conceptionOffsetDays: 261,
    today,
  });
  assert.equal(ivfRes.edd.toString(), '2027-06-19');
  console.log('Temporal due date tests passed.');
} else {
  console.log('Temporal not available in Node without temporal-polyfill; skipping Temporal tests.');
}

// 5. Nub angle calculation
const parallelAngle = calculateNubAngle(
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 10 },
  { x: 150, y: 12 }
);
assert.ok(parallelAngle <= 5, `Expected <= 5 deg, got ${parallelAngle}`);

const steepAngle = calculateNubAngle(
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 0 },
  { x: 140, y: -40 }
);
assert.equal(steepAngle, 45);

// 6. Gender estimation
const boyGuess = estimateGender({
  scanAge: 'nub',
  nubAngle: 38,
  skullShape: 'sloped',
});
assert.equal(boyGuess.outcome, 'boy');

const girlGuess = estimateGender({
  scanAge: 'nub',
  nubAngle: 6,
  skullShape: 'rounded',
});
assert.equal(girlGuess.outcome, 'girl');

const ramziAbdominal = estimateGender({
  scanAge: 'early',
  ramziSide: 'left',
  scanProbe: 'abdominal',
});
assert.equal(ramziAbdominal.outcome, 'boy');

// 7. Auto-analyzer synthetic tests (early 6-10w bright left vs 11-14w axis)
{
  const w = 160;
  const h = 110;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 20; y < 90; y++) {
    for (let x = 25; x < 70; x++) {
      const idx = (y * w + x) * 4;
      data[idx] = 220;
      data[idx + 1] = 220;
      data[idx + 2] = 220;
      data[idx + 3] = 255;
    }
  }
  const earlyRes = analyzeScanImageData({ width: w, height: h, data }, { scanAge: 'early', scanProbe: 'abdominal' });
  assert.equal(earlyRes.ok, true);
  assert.equal(earlyRes.ramziSide, 'left');

  const nubRes = analyzeScanImageData({ width: w, height: h, data }, { scanAge: 'nub' });
  assert.equal(nubRes.ok, true);
  assert.equal(typeof nubRes.estimatedAngle, 'number');
}

console.log('All predictor.js unit tests passed!');
