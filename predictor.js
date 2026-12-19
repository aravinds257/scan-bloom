/**
 * Pure obstetric due-date and ultrasound gender-theory calculation helpers.
 * Uses Temporal.PlainDate for location-agnostic calendar math without timezone drift.
 */

const FULL_TERM_DAYS = 280;

/**
 * Calculates the acute angle in degrees (0-90) between two line segments:
 * spine (p1 -> p2) and genital nub (p3 -> p4).
 */
export function calculateNubAngle(p1, p2, p3, p4) {
  const v1x = p2.x - p1.x;
  const v1y = p2.y - p1.y;
  const v2x = p4.x - p3.x;
  const v2y = p4.y - p3.y;

  const mag1 = Math.hypot(v1x, v1y);
  const mag2 = Math.hypot(v2x, v2y);
  if (mag1 < 1e-6 || mag2 < 1e-6) {
    return null;
  }

  const dot = Math.abs(v1x * v2x + v1y * v2y);
  const cosTheta = Math.min(1, Math.max(0, dot / (mag1 * mag2)));
  return Math.round((Math.acos(cosTheta) * 180) / Math.PI);
}

/**
 * Predicts Estimated Delivery Date (EDD), current gestational age, and milestones.
 * @param {object} params
 * @param {'lmp'|'scan'|'conception'} params.method
 * @param {string} [params.lmpDate] ISO date YYYY-MM-DD
 * @param {number} [params.cycleLength]
 * @param {string} [params.ultrasoundDate] ISO date YYYY-MM-DD
 * @param {number} [params.scanWeeks]
 * @param {number} [params.scanDays]
 * @param {string} [params.conceptionDate] ISO date YYYY-MM-DD
 * @param {number} [params.conceptionOffsetDays]
 * @param {Temporal.PlainDate} [params.today]
 */
export function calculateDueDate({
  method,
  lmpDate,
  cycleLength = 28,
  ultrasoundDate,
  scanWeeks = 12,
  scanDays = 0,
  conceptionDate,
  conceptionOffsetDays = 266,
  today = Temporal.Now.plainDateISO(),
}) {
  let edd;

  if (method === 'lmp') {
    const lmp = Temporal.PlainDate.from(lmpDate);
    const adjustment = Number(cycleLength) - 28;
    edd = lmp.add({ days: FULL_TERM_DAYS + adjustment });
  } else if (method === 'scan') {
    const scan = Temporal.PlainDate.from(ultrasoundDate);
    const gaAtScanDays = Number(scanWeeks) * 7 + Number(scanDays);
    edd = scan.add({ days: FULL_TERM_DAYS - gaAtScanDays });
  } else if (method === 'conception') {
    const conception = Temporal.PlainDate.from(conceptionDate);
    edd = conception.add({ days: Number(conceptionOffsetDays) });
  } else {
    throw new Error(`Unsupported calculation method: ${method}`);
  }

  const lmpEquivalent = edd.subtract({ days: FULL_TERM_DAYS });
  const gaDays = lmpEquivalent.until(today, { largestUnit: 'days' }).days;
  const daysRemaining = today.until(edd, { largestUnit: 'days' }).days;

  const clampedGaDays = Math.max(0, gaDays);
  const gaWeeks = Math.floor(clampedGaDays / 7);
  const gaRemDays = clampedGaDays % 7;

  let trimester = '1st Trimester';
  if (gaWeeks >= 28) {
    trimester = '3rd Trimester';
  } else if (gaWeeks >= 14) {
    trimester = '2nd Trimester';
  }

  const progressDays = Math.min(FULL_TERM_DAYS, Math.max(0, gaDays));
  const progressPct = Math.round((progressDays / FULL_TERM_DAYS) * 100);

  const likelyWindowStart = edd.subtract({ days: 14 }); // 38w 0d
  const likelyWindowEnd = edd.add({ days: 7 }); // 41w 0d

  const milestoneDefs = [
    { label: 'End of 1st Trimester (13w)', days: 91 },
    { label: 'Anatomy Scan Window (20w)', days: 140 },
    { label: 'Viability Milestone (24w)', days: 168 },
    { label: 'Early Term Begins (37w)', days: 259 },
    { label: 'Estimated Due Date (40w)', days: 280 },
  ];

  const milestones = milestoneDefs.map((m) => {
    const date = lmpEquivalent.add({ days: m.days });
    return {
      label: m.label,
      date,
      reached: Temporal.PlainDate.compare(today, date) >= 0,
    };
  });

  return {
    edd,
    lmpEquivalent,
    gaDays,
    gaWeeks,
    gaRemDays,
    daysRemaining,
    trimester,
    progressDays,
    progressPct,
    likelyWindowStart,
    likelyWindowEnd,
    milestones,
  };
}

/**
 * Estimates a playful gender lean from ultrasound scan measurements and observations.
 * Positive score = Boy lean, Negative score = Girl lean.
 */
export function estimateGender({
  scanAge = 'nub',
  nubAngle = null,
  nubDirection = 'unsure',
  skullShape = 'unsure',
  ramziSide = 'unsure',
  scanProbe = 'abdominal',
}) {
  let score = 0;
  let maxPossible = 0;
  const clues = [];

  const hasNumericAngle =
    nubAngle !== null && nubAngle !== '' && !Number.isNaN(Number(nubAngle));

  if (hasNumericAngle) {
    const angle = Number(nubAngle);
    const weight = scanAge === 'early' ? 1.0 : 2.5;
    maxPossible += weight;

    if (angle >= 30) {
      score += weight;
      clues.push(
        `Nub angle of ${angle}° (>= 30° upward tilt) points toward a Boy under Nub Theory.`
      );
    } else if (angle <= 12) {
      score -= weight;
      clues.push(
        `Nub angle of ${angle}° (<= 12° parallel to spine) points toward a Girl under Nub Theory.`
      );
    } else {
      clues.push(
        `Nub angle of ${angle}° is in the 13°–29° borderline zone (too close to call from angle alone).`
      );
    }

    if (scanAge === 'early') {
      clues.push(
        'Note: Before 11 weeks, the genital tubercle looks similar in both sexes, so Nub Theory confidence is lower.'
      );
    }
  } else if (nubDirection === 'up' || nubDirection === 'parallel') {
    const weight = scanAge === 'early' ? 0.8 : 1.8;
    maxPossible += weight;
    if (nubDirection === 'up') {
      score += weight;
      clues.push('Upward-angled nub observation leans Boy.');
    } else {
      score -= weight;
      clues.push('Flat / downward nub observation leans Girl.');
    }
  }

  if (skullShape === 'sloped' || skullShape === 'rounded') {
    const weight = 1.2;
    maxPossible += weight;
    if (skullShape === 'sloped') {
      score += weight;
      clues.push('Sloped forehead / squarer jaw profile leans Boy (Skull Theory).');
    } else {
      score -= weight;
      clues.push('Rounded forehead / softer jaw profile leans Girl (Skull Theory).');
    }
  }

  if (ramziSide === 'left' || ramziSide === 'right') {
    const weight = scanAge === 'early' ? 1.6 : 0.7;
    maxPossible += weight;
    // Transabdominal scans mirror left/right on screen; transvaginal scans do not.
    const anatomicalSide =
      scanProbe === 'abdominal'
        ? ramziSide === 'left'
          ? 'right'
          : 'left'
        : ramziSide;

    if (anatomicalSide === 'right') {
      score += weight;
      clues.push(
        `Placenta on the anatomical right (${
          scanProbe === 'abdominal' ? 'left on abdominal screen' : 'right on transvaginal scan'
        }) leans Boy under Ramzi Theory.`
      );
    } else {
      score -= weight;
      clues.push(
        `Placenta on the anatomical left (${
          scanProbe === 'abdominal' ? 'right on abdominal screen' : 'left on transvaginal scan'
        }) leans Girl under Ramzi Theory.`
      );
    }
  }

  if (clues.length === 0) {
    return {
      outcome: 'neutral',
      label: 'Not Enough Scan Clues Yet',
      emoji: '✨',
      confidenceText:
        'Measure the nub angle on your scan or select at least one visual clue above to generate a guess.',
      meterPct: 50,
      clues: ['No scan measurements or visual clues were selected.'],
    };
  }

  const ratio = maxPossible > 0 ? Math.abs(score) / maxPossible : 0;
  // Map confidence into a friendly 52% - 85% range (never claim 100% from scan theories)
  const confidencePct = Math.round(50 + ratio * 35);

  if (Math.abs(score) < 0.4) {
    return {
      outcome: 'neutral',
      label: 'Too Close to Call',
      emoji: '⚖️',
      confidenceText: 'Your scan clues are balanced between Boy and Girl.',
      meterPct: 50,
      clues,
    };
  }

  if (score > 0) {
    return {
      outcome: 'boy',
      label: 'Leaning Boy',
      emoji: '🩵',
      confidenceText: `Estimated ~${confidencePct}% lean toward a Boy based on your scan clues.`,
      meterPct: confidencePct,
      clues,
    };
  }

  return {
    outcome: 'girl',
    label: 'Leaning Girl',
    emoji: '🩷',
    confidenceText: `Estimated ~${confidencePct}% lean toward a Girl based on your scan clues.`,
    meterPct: confidencePct,
    clues,
  };
}
