/**
 * Client-side automatic ultrasound image analyzer.
 * Estimates fetal principal axis, caudal nub-region angle, and left/right
 * chorionic brightness distribution directly from ImageData pixels.
 */

function toGrayscale(data, idx) {
  return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
}

/**
 * Analyzes downsampled ultrasound ImageData and returns automatic scan clues
 * plus normalized [0..1] overlay coordinates for visual feedback.
 *
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} imageData
 * @param {{ scanAge?: 'early'|'nub'|'mid', scanProbe?: 'abdominal'|'vaginal' }} options
 */
export function analyzeScanImageData(imageData, { scanAge = 'nub', scanProbe = 'abdominal' } = {}) {
  const { width, height, data } = imageData;

  // Exclude outer HUD margins where ultrasound machines print text/annotations
  const x0 = Math.floor(width * 0.1);
  const x1 = Math.floor(width * 0.9);
  const y0 = Math.floor(height * 0.14);
  const y1 = Math.floor(height * 0.88);

  const gray = new Float32Array(width * height);
  let sum = 0;
  let count = 0;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * width + x) * 4;
      const lum = toGrayscale(data, idx);
      gray[y * width + x] = lum;
      sum += lum;
      count++;
    }
  }

  const mean = count > 0 ? sum / count : 0;
  let varSum = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const diff = gray[y * width + x] - mean;
      varSum += diff * diff;
    }
  }
  const std = count > 0 ? Math.sqrt(varSum / count) : 0;
  const threshold = Math.min(195, Math.max(75, mean + 0.75 * std));

  // Weighted moments for bright tissue in ROI
  let m00 = 0;
  let m10 = 0;
  let m01 = 0;
  let leftMass = 0;
  let rightMass = 0;
  const midX = (x0 + x1) / 2;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const lum = gray[y * width + x];
      if (lum > threshold) {
        const w = lum - threshold;
        m00 += w;
        m10 += x * w;
        m01 += y * w;
        if (x < midX) leftMass += w;
        else rightMass += w;
      }
    }
  }

  if (m00 < 1e-3) {
    return {
      ok: false,
      summary: 'Image is too dark or low-contrast to auto-detect landmarks. Try adjusting or using the visual guide below.',
    };
  }

  const cx = m10 / m00;
  const cy = m01 / m00;

  const totalLR = leftMass + rightMass || 1;
  const leftPct = Math.round((leftMass / totalLR) * 100);
  const rightPct = 100 - leftPct;

  // Early scan (6-10w): Ramzi Theory left/right chorionic brightness
  if (scanAge === 'early') {
    const diff = Math.abs(leftPct - rightPct);
    const ramziSide = diff >= 4 ? (leftPct > rightPct ? 'left' : 'right') : 'unsure';
    const sideLabel =
      ramziSide === 'unsure'
        ? 'roughly balanced between left and right'
        : `stronger on the screen ${ramziSide} (${Math.max(leftPct, rightPct)}%)`;

    return {
      ok: true,
      mode: 'early',
      leftPct,
      rightPct,
      ramziSide,
      fetalAxis: {
        cx: cx / width,
        cy: cy / height,
        angleDeg: 0,
      },
      summary: `Auto-analyzed 6–10w scan (${scanProbe}): bright placental/chorionic signal is ${sideLabel}.`,
    };
  }

  // 11-14w+ scan: Principal fetal axis via central moments
  let mu20 = 0;
  let mu02 = 0;
  let mu11 = 0;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const lum = gray[y * width + x];
      if (lum > threshold) {
        const w = lum - threshold;
        const dx = x - cx;
        const dy = y - cy;
        mu20 += w * dx * dx;
        mu02 += w * dy * dy;
        mu11 += w * dx * dy;
      }
    }
  }

  const axisAngleRad = 0.5 * Math.atan2(2 * mu11, mu20 - mu02);
  const ux = Math.cos(axisAngleRad);
  const uy = Math.sin(axisAngleRad);

  // Project bright pixels along principal axis to find head vs caudal (rump) end
  let minProj = Infinity;
  let maxProj = -Infinity;
  let negMass = 0;
  let posMass = 0;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const lum = gray[y * width + x];
      if (lum > threshold) {
        const proj = (x - cx) * ux + (y - cy) * uy;
        if (proj < minProj) minProj = proj;
        if (proj > maxProj) maxProj = proj;
        if (proj < 0) negMass += lum - threshold;
        else posMass += lum - threshold;
      }
    }
  }

  // Head usually has larger bright mass; caudal/rump is the lighter end
  const caudalSign = posMass <= negMass ? 1 : -1;
  const span = Math.max(20, maxProj - minProj);
  const caudalCenterProj = caudalSign * (span * 0.28);
  const caudalX = Math.min(x1 - 5, Math.max(x0 + 5, cx + ux * caudalCenterProj));
  const caudalY = Math.min(y1 - 5, Math.max(y0 + 5, cy + uy * caudalCenterProj));
  const boxRadius = Math.max(14, Math.round(span * 0.16));

  // Structure tensor in caudal ROI to estimate dominant edge angle relative to spine axis
  let jxx = 0;
  let jyy = 0;
  let jxy = 0;

  const rx0 = Math.max(x0 + 1, Math.floor(caudalX - boxRadius));
  const rx1 = Math.min(x1 - 2, Math.ceil(caudalX + boxRadius));
  const ry0 = Math.max(y0 + 1, Math.floor(caudalY - boxRadius));
  const ry1 = Math.min(y1 - 2, Math.ceil(caudalY + boxRadius));

  for (let y = ry0; y <= ry1; y++) {
    for (let x = rx0; x <= rx1; x++) {
      const gx =
        gray[y * width + (x + 1)] - gray[y * width + (x - 1)];
      const gy =
        gray[(y + 1) * width + x] - gray[(y - 1) * width + x];
      const mag2 = gx * gx + gy * gy;
      if (mag2 > 150) {
        // Tangent vector is (-gy, gx)
        const tx = -gy;
        const ty = gx;
        jxx += tx * tx;
        jyy += ty * ty;
        jxy += tx * ty;
      }
    }
  }

  let estimatedAngle = 18;
  if (jxx + jyy > 1e-3) {
    const edgeAngleRad = 0.5 * Math.atan2(2 * jxy, jxx - jyy);
    const ex = Math.cos(edgeAngleRad);
    const ey = Math.sin(edgeAngleRad);
    const cosDiff = Math.min(1, Math.abs(ux * ex + uy * ey));
    estimatedAngle = Math.round((Math.acos(cosDiff) * 180) / Math.PI);
  }

  let leanLabel = 'Borderline (13°–29°)';
  let nubDirection = 'unsure';
  if (estimatedAngle >= 30) {
    leanLabel = 'Upward tilt — Boy lean';
    nubDirection = 'up';
  } else if (estimatedAngle <= 12) {
    leanLabel = 'Parallel to spine — Girl lean';
    nubDirection = 'parallel';
  }

  return {
    ok: true,
    mode: 'nub',
    estimatedAngle,
    nubDirection,
    leanLabel,
    fetalAxis: {
      cx: cx / width,
      cy: cy / height,
      angleDeg: (axisAngleRad * 180) / Math.PI,
      spanNorm: span / Math.max(width, height),
    },
    caudalRegion: {
      x: caudalX / width,
      y: caudalY / height,
      radiusNorm: boxRadius / Math.max(width, height),
    },
    summary: `Auto-detected fetal axis & caudal zone: ~${estimatedAngle}° (${leanLabel}). No manual pointers needed—you can still refine below if you wish.`,
  };
}
